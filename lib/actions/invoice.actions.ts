"use server"

import { revalidatePath } from "next/cache";
import { connectToDB } from "../mongoose";
import { Types } from "mongoose";
import Invoice from "../models/invoice.models";
import TreatmentPlan from "../models/treatment-plan.models";
import ChartAccount from "../models/accounting/chart-account.models";
import History from "../models/history.models";
import { User, withAuth } from "../helpers/auth";
import { deleteDocument } from "./trash.actions";
import { computeInvoiceTotals } from "../finance/calc";
import { nextSequence, nextUniqueNumber } from "../models/counter.models";
import { getSettingsInternal } from "./accounting/accounting-settings.actions";
import { postLedgerEntryLines, resolveAccountByCode, reverseLedgerEntry } from "./accounting/bridge.actions";
import { pickCategoryCode } from "../accounting/category-code";
import { isBalanced } from "../accounting/ledger";

interface InvoiceItemInput {
    description: string;
    procedureId?: string | null;
    tooth?: number | null;
    quantity: number;
    unitPrice: number;
    // Revenue category (e.g. "Consultation", "Optical Sales", "Pharmacy Sales",
    // "Laboratory Sales") driving the per-category revenue account mapping.
    category?: string | null;
    // Chart-of-accounts account this line posts revenue to (overrides the
    // category-based default).
    accountId?: string | null;
}

interface InvoiceValues {
    patientId: string;
    treatmentPlanId?: string | null;
    items: InvoiceItemInput[];
    tax?: number;
    discount?: number;
    dueDate?: string | null;
    notes?: string;
}

async function generateInvoiceNumber(): Promise<string> {
    const year = new Date().getFullYear();
    // Atomic per-year sequence — safe under concurrent creation.
    return nextUniqueNumber(
        `invoice-${year}`,
        (seq) => `INV-${year}-${String(seq).padStart(5, "0")}`,
        async (value) => !!(await Invoice.exists({ invoiceNumber: value })),
    );
}

function computeTotals(items: InvoiceItemInput[], tax = 0, discount = 0) {
    // Delegates to the shared, unit-tested pure helper.
    return computeInvoiceTotals(items, tax, discount);
}

async function _createInvoice(user: User, values: InvoiceValues) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();

        const { withAmounts, subtotal, total } = computeTotals(values.items, values.tax, values.discount);
        const invoiceNumber = await generateInvoiceNumber();

        const invoice = new Invoice({
            invoiceNumber,
            patientId: values.patientId,
            treatmentPlanId: values.treatmentPlanId || null,
            items: withAmounts,
            subtotal,
            tax: Number(values.tax || 0),
            discount: Number(values.discount || 0),
            total,
            amountPaid: 0,
            balance: total,
            status: total > 0 ? "unpaid" : "paid",
            dueDate: values.dueDate ? new Date(values.dueDate) : null,
            notes: values.notes || "",
            createdBy: user._id,
            action_type: "created",
        });

        const history = new History({
            actionType: "INVOICE_CREATED",
            details: { itemId: invoice._id, deletedAt: new Date() },
            message: `${user.fullName} created invoice ${invoiceNumber} on ${new Date().toLocaleString()}.`,
            performedBy: user._id,
            entityId: invoice._id,
            entityType: "INVOICE",
        });

        await Promise.all([invoice.save(), history.save()]);

        // Auto-sync to accounting: post a balanced double-entry JournalEntry
        // (Dr Accounts Receivable / Cr Revenue per line category). Best-effort
        // and non-throwing so an invoice is never blocked by a missing mapping.
        try {
            await postInvoiceJournalEntry(user, invoice, withAmounts as unknown as IInvoiceItem[]);
        } catch (error) {
            console.error("Invoice: auto-post to ledger failed (non-fatal):", error);
        }

        return JSON.parse(JSON.stringify(invoice));
    } catch (error) {
        console.log("unable to create invoice", error);
        throw error;
    }
}

/**
 * Post the invoice as a balanced JournalEntry (source:"invoice", sourceId=invoice id):
 *   Dr Accounts Receivable  = invoice total
 *   Cr Revenue (per line category) = sum of line amounts mapped to each revenue account
 *
 * Resolves each line's revenue account from the item's `accountId` link (if set),
 * else the clinic's per-category revenue mapping (`revenueByCategory`), else the
 * global `revenue` default. Skips (no-op) when total is not positive or either
 * side fails to resolve — never throws, never persists an unbalanced entry.
 */
async function postInvoiceJournalEntry(
    user: User,
    invoice: IInvoice,
    withAmounts: IInvoiceItem[],
    overrideRevenueAccountId?: string | null,
): Promise<{ posted: boolean; reason?: string }> {
    const cents = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
    const total = cents(Number(invoice.total));
    if (!(total > 0)) return { posted: false, reason: "Invoice total is zero; nothing to post." };

    const settings = await getSettingsInternal();
    if (!settings) {
        console.error("Invoice: accounting settings unavailable; skipped ledger post.");
        return { posted: false, reason: "Accounting settings are not configured." };
    }

    const map = settings.defaultAccounts || {};
    const arCode = map.accountsReceivable;
    const arAccount = await resolveAccountByCode(arCode);
    if (!arAccount) {
        console.error(`Invoice: no Accounts Receivable account (code ${arCode ?? "?"}); skipped ledger post.`);
        return { posted: false, reason: `No Accounts Receivable account found in the chart of accounts (code ${arCode ?? "not set"}).` };
    }

    // Optional user-chosen revenue account: overrides every line's account and
    // also absorbs any tax/discount residual.
    let overrideAccount: { _id: Types.ObjectId; code: string } | null = null;
    if (overrideRevenueAccountId) {
        if (!Types.ObjectId.isValid(overrideRevenueAccountId)) {
            return { posted: false, reason: "The selected revenue account is not valid." };
        }
        const acct = await ChartAccount.findById(overrideRevenueAccountId);
        if (!acct || acct.del_flag === true || acct.isActive === false) {
            return { posted: false, reason: "The selected revenue account was not found or is inactive." };
        }
        if (acct.type !== "revenue") {
            return { posted: false, reason: `Account ${acct.code} is not a revenue account.` };
        }
        overrideAccount = { _id: new Types.ObjectId(String(acct._id)), code: acct.code };
    }

    // Aggregate credits by resolved revenue account id.
    const creditByAccount = new Map<string, { code: string; accountId: string; amount: number }>();
    const unresolved: string[] = [];
    for (const line of withAmounts) {
        const lineAmount = cents(Number(line.amount));
        if (!(lineAmount > 0)) continue;

        let code: string | null = null;
        let accountId: string | null = null;

        // 0. User-chosen account for the whole invoice.
        if (overrideAccount) {
            code = overrideAccount.code;
            accountId = overrideAccount._id.toString();
        }
        // 1. Explicit per-line account link wins.
        if (!code && line.accountId) {
            const acct = await ChartAccount.findById(line.accountId);
            if (acct && acct.del_flag !== true) {
                code = acct.code;
                accountId = acct._id.toString();
            }
        }
        // 2. Per-category revenue mapping → global revenue default → skip.
        if (!code) {
            code = pickCategoryCode(
                map.revenueByCategory as Record<string, string> | undefined,
                line.category || undefined,
                map.revenue,
            );
            if (code) {
                const resolved = await resolveAccountByCode(code);
                if (resolved) accountId = resolved._id.toString();
            }
        }

        if (!code || !accountId) {
            console.error(
                `Invoice: no revenue account resolved for line "${line.description}" (category=${line.category ?? "-"}); skipped that line.`,
            );
            unresolved.push(line.description || "(item)");
            continue;
        }

        const key = accountId;
        const existing = creditByAccount.get(key);
        if (existing) existing.amount = cents(existing.amount + lineAmount);
        else creditByAccount.set(key, { code, accountId, amount: lineAmount });
    }

    if (creditByAccount.size === 0) {
        console.error("Invoice: no revenue account lines resolved; skipped ledger post.");
        return { posted: false, reason: "No revenue account could be resolved for the invoice items. Link the items to a revenue account or set the default revenue account in accounting settings." };
    }
    if (unresolved.length) {
        return { posted: false, reason: `No revenue account resolved for: ${unresolved.join(", ")}. Link these items to a revenue account.` };
    }

    const subtotal = cents(Array.from(creditByAccount.values()).reduce((s, { amount }) => s + amount, 0));
    const revenueDefaultCode = map.revenue;
    const revenueDefaultAccount = overrideAccount
        ? overrideAccount
        : revenueDefaultCode ? await resolveAccountByCode(revenueDefaultCode) : null;

    const lines: { accountId: string; debit?: number; credit?: number; memo: string }[] = [
        { accountId: arAccount._id.toString(), debit: total, memo: `Invoice ${invoice.invoiceNumber} — Accounts Receivable` },
    ];
    for (const { code, accountId, amount } of creditByAccount.values()) {
        lines.push({ accountId, credit: amount, memo: `Invoice ${invoice.invoiceNumber} — ${code}` });
    }

    // Reconcile tax/discount so debits always equal credits (total = subtotal +
    // tax − discount). The residual rolls into the default revenue account:
    //   net tax   (>0) → extra credit to revenue
    //   net discount (<0) → extra debit to revenue (contra-revenue)
    const residual = cents(total - subtotal);
    if (residual !== 0 && !revenueDefaultAccount) {
        return { posted: false, reason: `Default revenue account (code ${revenueDefaultCode ?? "not set"}) not found; it is needed for tax/discount.` };
    }
    if (residual > 0 && revenueDefaultAccount) {
        lines.push({ accountId: revenueDefaultAccount._id.toString(), credit: residual, memo: `Invoice ${invoice.invoiceNumber} — tax` });
    } else if (residual < 0 && revenueDefaultAccount) {
        lines.push({ accountId: revenueDefaultAccount._id.toString(), debit: -residual, memo: `Invoice ${invoice.invoiceNumber} — discount` });
    }

    // Guard: never persist an unbalanced entry.
    if (!isBalanced(lines)) {
        console.error("Invoice: constructed journal entry is not balanced; skipped.");
        return { posted: false, reason: "The journal entry would not balance (debits and credits differ)." };
    }

    const je = await postLedgerEntryLines(user, {
        lines,
        memo: `Invoice ${invoice.invoiceNumber}`,
        source: "invoice",
        sourceId: invoice._id ? String(invoice._id) : null,
    });

    if (je) {
        invoice.journalEntryId = je.journalEntryId as never;
        invoice.mod_flag = true;
        invoice.action_type = "updated";
        await (invoice as any).save();
        return { posted: true };
    }
    return { posted: false, reason: "The ledger rejected the entry (the accounting period may be closed; see the server log)." };
}
export const createInvoice = await withAuth(_createInvoice, "billingManagement");

async function _createInvoiceFromPlan(user: User, treatmentPlanId: string) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();

        const plan = await TreatmentPlan.findById(treatmentPlanId);
        if (!plan) throw new Error("Treatment plan not found");

        const items: InvoiceItemInput[] = (plan.items || []).map((it) => ({
            description: it.procedureName + (it.tooth ? ` (Tooth ${it.tooth})` : ""),
            procedureId: it.procedureId ? String(it.procedureId) : null,
            tooth: it.tooth ?? null,
            quantity: 1,
            unitPrice: it.cost,
        }));

        return _createInvoice(user, {
            patientId: String(plan.patientId),
            treatmentPlanId,
            items,
            notes: `Generated from treatment plan: ${plan.title}`,
        });
    } catch (error) {
        console.log("unable to create invoice from plan", error);
        throw error;
    }
}
export const createInvoiceFromPlan = await withAuth(_createInvoiceFromPlan, "billingManagement");

/**
 * Replace an invoice's line items (and optionally tax/discount) and recompute
 * subtotal/total/balance/status. Preserves amountPaid. Used by the billing
 * invoice-detail custom line-item editor. Rejects edits to a cancelled invoice.
 */
async function _updateInvoiceItems(
    user: User,
    invoiceId: string,
    items: InvoiceItemInput[],
    tax: number | undefined,
    discount: number | undefined,
    path?: string
) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();

        const invoice = await Invoice.findById(invoiceId);
        if (!invoice) throw new Error("Invoice not found");
        if (invoice.status === "cancelled") throw new Error("Cannot edit a cancelled invoice");

        const nextTax = tax === undefined ? Number(invoice.tax) || 0 : Number(tax) || 0;
        const nextDiscount = discount === undefined ? Number(invoice.discount) || 0 : Number(discount) || 0;
        const { withAmounts, subtotal, total } = computeTotals(items || [], nextTax, nextDiscount);

        const amountPaid = Number(invoice.amountPaid) || 0;
        invoice.items = withAmounts as never;
        invoice.subtotal = subtotal;
        invoice.tax = nextTax;
        invoice.discount = nextDiscount;
        invoice.total = total;
        invoice.balance = Math.max(0, total - amountPaid);
        invoice.status = amountPaid <= 0 ? "unpaid" : invoice.balance <= 0 ? "paid" : "partial";
        invoice.mod_flag = true;
        invoice.modifiedBy = user._id;
        invoice.action_type = "updated";
        await invoice.save();

        // Re-post the ledger entry: reverse the previously posted entry (if any)
        // and create a fresh one mirroring the updated line items.
        // Post the new entry first; only reverse the old one once the new one
        // exists, so a failed re-post never leaves the invoice off the books.
        const priorEntryId = invoice.journalEntryId ? String(invoice.journalEntryId) : null;
        const hasTotal = (Number(invoice.total) || 0) > 0;
        let reposted = false;
        if (hasTotal) {
            try {
                reposted = (await postInvoiceJournalEntry(user, invoice, withAmounts as unknown as IInvoiceItem[])).posted;
            } catch (error) {
                console.error("Invoice: re-post to ledger after item update failed (non-fatal):", error);
            }
        }
        if (priorEntryId && (reposted || !hasTotal)) {
            try {
                await reverseLedgerEntry(user, priorEntryId);
            } catch (error) {
                console.error("Invoice: failed to reverse prior journal entry (non-fatal):", error);
            }
            if (!reposted) {
                invoice.journalEntryId = null as never;
                await invoice.save();
            }
        }

        await History.create({
            actionType: "INVOICE_UPDATED",
            details: { itemId: invoice._id, deletedAt: new Date() },
            message: `${user.fullName} updated invoice ${invoice.invoiceNumber} line items on ${new Date().toLocaleString()}.`,
            performedBy: user._id,
            entityId: invoice._id,
            entityType: "INVOICE",
        });

        if (path) revalidatePath(path);
        revalidatePath("/dashboard/billing/invoices");
        return JSON.parse(JSON.stringify(invoice));
    } catch (error) {
        console.error("Error updating invoice items:", error);
        throw error;
    }
}
export const updateInvoiceItems = await withAuth(_updateInvoiceItems, "billingManagement");

async function _getAllInvoices(user: User) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();
        const invoices = await Invoice.find({ del_flag: false })
            .populate("patientId", "fullName patientId")
            .sort({ createdAt: -1 });
        if (!invoices || invoices.length === 0) return [];
        return JSON.parse(JSON.stringify(invoices));
    } catch (error) {
        console.error("Error fetching invoices:", error);
        throw error;
    }
}
export const getAllInvoices = await withAuth(_getAllInvoices);

async function _getInvoicesByPatient(user: User, patientId: string) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();
        const invoices = await Invoice.find({ patientId, del_flag: false }).sort({ createdAt: -1 });
        if (!invoices || invoices.length === 0) return [];
        return JSON.parse(JSON.stringify(invoices));
    } catch (error) {
        console.error("Error fetching patient invoices:", error);
        throw error;
    }
}
export const getInvoicesByPatient = await withAuth(_getInvoicesByPatient);

async function _getInvoiceById(user: User, id: string) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();
        const invoice = await Invoice.findById(id).populate("patientId", "fullName patientId phone email address");
        return JSON.parse(JSON.stringify(invoice));
    } catch (error) {
        console.log("unable to fetch invoice", error);
        throw error;
    }
}
export const getInvoiceById = await withAuth(_getInvoiceById);

async function _updateInvoiceStatus(user: User, id: string, status: string, path: string) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();
        const updated = await Invoice.findByIdAndUpdate(
            id,
            { $set: { status, mod_flag: true, modifiedBy: user._id, action_type: "updated" } },
            { new: true }
        );
        if (path) revalidatePath(path);
        return JSON.parse(JSON.stringify(updated));
    } catch (error) {
        console.error("Error updating invoice status:", error);
        throw error;
    }
}
export const updateInvoiceStatus = await withAuth(_updateInvoiceStatus, "billingManagement");

async function _deleteInvoice(user: User, id: string) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();
        const invoice = await Invoice.findById(id);
        if (!invoice || !invoice._id) throw new Error("Invoice not found");

        await deleteDocument({
            actionType: "INVOICE_DELETED",
            documentId: invoice._id.toString(),
            collectionName: "Invoice",
            userId: `${user._id}`,
            trashMessage: `Invoice ${invoice.invoiceNumber} (ID: ${id}) was moved to trash by ${user.fullName}.`,
            historyMessage: `${user.fullName} deleted invoice ${invoice.invoiceNumber} on ${new Date().toLocaleString()}.`,
        });

        return { success: true, message: "Invoice deleted successfully" };
    } catch (error) {
        console.log("error while deleting invoice", error);
        throw error;
    }
}
export const deleteInvoice = await withAuth(_deleteInvoice, "billingManagement");


/**
 * Sum the patient's outstanding invoice balances (unpaid/partial), optionally
 * excluding one invoice (e.g. the current visit's own invoice) so the caller
 * can show "previous outstanding" separately from the current visit balance.
 */
async function _getPatientOutstanding(user: User, patientId: string, excludeInvoiceId?: string) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();
        const query: Record<string, unknown> = {
            patientId,
            del_flag: false,
            status: { $in: ["unpaid", "partial"] },
        };
        if (excludeInvoiceId) query._id = { $ne: excludeInvoiceId };
        const invoices = await Invoice.find(query).select("balance invoiceNumber");
        const total = invoices.reduce((s, inv) => s + (Number(inv.balance) || 0), 0);
        return { total, count: invoices.length };
    } catch (error) {
        console.error("Error computing patient outstanding:", error);
        return { total: 0, count: 0 };
    }
}
export const getPatientOutstanding = await withAuth(_getPatientOutstanding);

/**
 * Manually post (or re-post) an invoice to the accounting ledger, linking it
 * to the chart of accounts. Useful for:
 *   - Invoices that were never auto-synced (e.g. created before this feature).
 *   - Re-linking an existing invoice to different revenue accounts.
 *
 * Reverses any previously posted JournalEntry for this invoice, then posts a
 * fresh balanced entry (Dr Accounts Receivable / Cr Revenue per line category)
 * using the line items' accountId/category and the clinic's account mappings.
 * Best-effort and non-throwing — never blocks the caller.
 */
async function _postInvoiceToLedger(user: User, invoiceId: string, revenueAccountId?: string | null) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();

        const invoice = await Invoice.findById(invoiceId);
        if (!invoice) return { success: false, message: "Invoice not found." };

        const total = Number(invoice.total) || 0;
        if (!(total > 0)) {
            return { success: false, message: "This invoice has a zero total; there is nothing to post." };
        }

        // Post the fresh entry first, then reverse the previous one (if any), so we
        // never double-book and never leave the invoice unposted on failure.
        const priorEntryId = invoice.journalEntryId ? String(invoice.journalEntryId) : null;
        const result = await postInvoiceJournalEntry(user, invoice, invoice.items as unknown as IInvoiceItem[], revenueAccountId);
        if (!result.posted) {
            return { success: false, message: result.reason || "Could not post the invoice to the ledger." };
        }
        if (priorEntryId) {
            try {
                await reverseLedgerEntry(user, priorEntryId);
            } catch (error) {
                console.error("Invoice: failed to reverse prior journal entry (non-fatal):", error);
            }
        }

        await History.create({
            actionType: "INVOICE_LEDGER_POSTED",
            details: { itemId: invoice._id, deletedAt: new Date() },
            message: `${user.fullName} posted invoice ${invoice.invoiceNumber} to the ledger on ${new Date().toLocaleString()}.`,
            performedBy: user._id,
            entityId: invoice._id,
            entityType: "INVOICE",
        });

        revalidatePath("/dashboard/billing/invoices");
        revalidatePath("/dashboard/account/journal-entries");
        return { success: true, message: "Invoice posted to the ledger." };
    } catch (error) {
        console.error("Error posting invoice to ledger:", error);
        return { success: false, message: error instanceof Error ? error.message : "Could not post the invoice to the ledger." };
    }
}
export const postInvoiceToLedger = await withAuth(_postInvoiceToLedger, "billingManagement");

/**
 * Active revenue accounts for the "Post to Ledger" picker, plus the code of the
 * default revenue account from accounting settings (used to preselect).
 */
async function _listRevenueAccounts(user: User) {
    try {
        if (!user) throw new Error("User not authenticated");
        await connectToDB();
        const [accounts, settings] = await Promise.all([
            ChartAccount.find({ type: "revenue", del_flag: { $ne: true }, isActive: { $ne: false } })
                .select("code name")
                .sort({ code: 1 })
                .lean(),
            getSettingsInternal(),
        ]);
        return {
            accounts: accounts.map((a) => ({ _id: String(a._id), code: String(a.code), name: String(a.name) })),
            defaultCode: (settings?.defaultAccounts?.revenue as string | undefined) ?? null,
        };
    } catch (error) {
        console.error("Error listing revenue accounts:", error);
        return { accounts: [], defaultCode: null };
    }
}
export const listRevenueAccounts = await withAuth(_listRevenueAccounts, "billingManagement");
