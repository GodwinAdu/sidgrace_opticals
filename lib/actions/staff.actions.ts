"use server"

import { compare, hash } from "bcryptjs";
import Staff from "../models/staff.models";
import { connectToDB } from "../mongoose";
import { User, withAuth } from "../helpers/auth";
import { login } from "../helpers/user.actions";
import Department from "../models/department.models";
import History from "../models/history.models";
import { deleteDocument } from "./trash.actions";
import { getClinicName, sendSms } from "../helpers/sms";
import { actionError } from "../helpers/action-error";


interface LoginProps {
    username: string;
    password: string;
    rememberMe: boolean
}
interface CreateStaffValues {
    username: string;
    password: string;
    email: string;
    phone: string;
    department: string;
    fullName: string;
    [key: string]: unknown; // Add this if there are additional dynamic fields
}

async function _createStaff(user: User, values: CreateStaffValues) {
    try {
        if (!user) throw new Error("User not authenticated");


        const { password, username } = values
        await connectToDB();
        const [existingUserByUsername, existingUserByEmail, existingUserByPhone, department] = await Promise.all([
            Staff.findOne({ username }),
            Staff.findOne({ email: values.email }),
            Staff.findOne({ phone: values.phone }),
            Department.findById(values.department as string)
        ])
        // One clear reason at a time (returned, not thrown, so the form can show it).
        if (existingUserByUsername) return actionError(`The username "${username}" is already taken by ${existingUserByUsername.fullName}. Choose a different username.`);
        if (existingUserByEmail) return actionError(`The email ${values.email} is already used by ${existingUserByEmail.fullName}.`);
        if (existingUserByPhone) return actionError(`The phone number ${values.phone} is already used by ${existingUserByPhone.fullName}.`);
        if (!department) return actionError("Please select a department for this staff member. If the list is empty, create a department first under Manage Users > Departments.");

        const hashedPassword = await hash(password, 10)

        // Mass-assignment guard (defense-in-depth): strip server-managed audit /
        // identity fields so a client cannot forge them through the `[key:
        // string]` index signature. Legitimate staff fields (role, department,
        // profile) are admin-set and preserved; only server-owned bookkeeping is
        // removed and re-stamped below.
        const safeValues: Record<string, unknown> = { ...values };
        const PROTECTED_FIELDS = [
            "_id",
            "createdBy",
            "modifiedBy",
            "deletedBy",
            "del_flag",
            "mod_flag",
            "action_type",
            "createdAt",
            "updatedAt",
            "lastLogin",
        ];
        for (const protectedKey of PROTECTED_FIELDS) {
            if (protectedKey in safeValues) delete safeValues[protectedKey];
        }

        const newUser = new Staff({
            ...safeValues,
            password: hashedPassword,
            createdBy: user._id,
            action_type: "created"
        });

        department.employees.push(newUser._id)
        const history = new History({
            actionType: 'STAFF_CREATED',
            details: {
                itemId: newUser._id,
                deletedAt: new Date(),
            },
            message: `User ${user.fullName} created Staff named "${newUser.fullName}" (ID: ${newUser._id}) on ${new Date()}.`,
            performedBy: user._id, // User who performed the action,    
            entityId: newUser._id,  // The ID of the deleted unit
            entityType: 'STAFF',  // The type of the entity
        });

        await Promise.all([
            newUser.save(),
            department.save(),
            history.save()
        ]);

        // Best-effort welcome SMS: never fails staff creation (sendSms does not throw).
        // The password is deliberately NOT sent: SMS is stored in plain text on phones,
        // the gateway and our message history. The admin hands it over in person.
        const clinicName = await getClinicName();
        const sms = await sendSms({
            to: values.phone,
            recipientName: values.fullName,
            source: "staff-welcome",
            message: `Dear ${values.fullName}, your ${clinicName} staff account has been created. Username: ${values.username}. Your administrator will give you your temporary password. Please change it when you first sign in.`,
        });
        if (!sms.success) console.warn(`Staff welcome SMS not sent${sms.queued ? " (queued for retry)" : ""}: ${sms.message}`);

        return { success: true as const, id: String(newUser._id) };
    } catch (error) {
        console.log("something went wrong", error);
        if ((error as { code?: number })?.code === 11000) {
            return actionError("A staff member with the same username, email or license number already exists.");
        }
        throw error;
    }
}

export const createStaff = await withAuth(_createStaff, "staffManagement")

/** Fields a client may never set through the update form. */
const STAFF_PROTECTED_FIELDS = [
    "_id",
    "createdBy",
    "modifiedBy",
    "deletedBy",
    "del_flag",
    "mod_flag",
    "action_type",
    "createdAt",
    "updatedAt",
    "lastLogin",
    "confirmPassword",
    "sendWelcomeEmail",
    "compensation",
];

/**
 * The built-in System Administrator account (username "admin", created by
 * scripts/seed-admin.mjs). It is the account that can always get back in, so it
 * can never be deleted, deactivated, banned, demoted or renamed. Its name, email,
 * phone and password can still be changed.
 */
const SYSTEM_ADMIN_USERNAME = "admin";
const isSystemAdmin = (staff: { username?: string } | null | undefined) =>
    !!staff && staff.username === SYSTEM_ADMIN_USERNAME;

async function _updateStaff(user: User, id: string, values: Record<string, unknown>) {
    try {
        if (!user) throw new Error("User not authenticated");
        if (!id) throw new Error("Staff id is required");
        await connectToDB();

        const staff = await Staff.findById(id);
        if (!staff) throw new Error("Staff not found");

        const updates: Record<string, unknown> = { ...values };
        for (const key of STAFF_PROTECTED_FIELDS) delete updates[key];

        if (isSystemAdmin(staff)) {
            if (typeof updates.username === "string" && updates.username.trim() !== SYSTEM_ADMIN_USERNAME) {
                throw new Error(`The System Administrator's username must stay "${SYSTEM_ADMIN_USERNAME}".`);
            }
            if (typeof updates.role === "string" && updates.role !== staff.role) {
                throw new Error("The System Administrator's role cannot be changed.");
            }
            if (updates.isActive === false || updates.isActive === "false") {
                throw new Error("The System Administrator account cannot be deactivated.");
            }
            if (updates.isBanned === true || updates.isBanned === "true") {
                throw new Error("The System Administrator account cannot be banned.");
            }
        }

        // Normalise the identity fields the same way the model stores them.
        if (typeof updates.email === "string") updates.email = updates.email.trim().toLowerCase();
        if (typeof updates.username === "string") updates.username = updates.username.trim();
        if (typeof updates.phone === "string") updates.phone = updates.phone.trim();

        // Uniqueness: only against OTHER staff, so saving without changing them works.
        const checks: { field: string; label: string }[] = [
            { field: "username", label: "Username" },
            { field: "email", label: "Email" },
            { field: "phone", label: "Phone number" },
        ];
        for (const { field, label } of checks) {
            const v = updates[field];
            if (typeof v === "string" && v) {
                const clash = await Staff.findOne({ [field]: v, _id: { $ne: staff._id } }).select("_id");
                if (clash) throw new Error(`${label} is already used by another staff member`);
            }
        }

        // Password: only change it when a new one was typed in.
        if (typeof updates.password === "string" && updates.password.trim()) {
            updates.password = await hash(updates.password, 10);
        } else {
            delete updates.password;
        }

        // Department: keep Department.employees in sync when it changes.
        const oldDeptId = staff.department ? String(staff.department) : "";
        const newDeptId = typeof updates.department === "string" ? updates.department : oldDeptId;
        if (newDeptId && newDeptId !== oldDeptId) {
            const newDept = await Department.findById(newDeptId).select("_id");
            if (!newDept) throw new Error("Selected department not found");
        }

        Object.assign(staff, updates, {
            modifiedBy: user._id,
            mod_flag: true,
            action_type: "updated",
        });
        await staff.save();

        if (newDeptId !== oldDeptId) {
            await Promise.all([
                oldDeptId ? Department.updateOne({ _id: oldDeptId }, { $pull: { employees: staff._id } }).catch(() => null) : null,
                newDeptId ? Department.updateOne({ _id: newDeptId }, { $addToSet: { employees: staff._id } }) : null,
            ]);
        }

        await History.create({
            actionType: "STAFF_UPDATED",
            details: { itemId: staff._id, updatedAt: new Date() },
            message: `User ${user.fullName} updated staff "${staff.fullName}" (ID: ${staff._id}) on ${new Date().toLocaleString()}.`,
            performedBy: user._id,
            entityId: staff._id,
            entityType: "STAFF",
        });

        const plain = JSON.parse(JSON.stringify(staff));
        delete plain.password;
        return { success: true as const, staff: plain };
    } catch (error) {
        // Returned (not thrown) so the form can show the reason; production builds
        // replace thrown server-action messages with a generic error.
        console.log("error while updating staff", error);
        const message = (error as { code?: number })?.code === 11000
            ? "Username, email or license number is already used by another staff member"
            : error instanceof Error ? error.message : "Could not update staff";
        return { success: false as const, error: message };
    }
}

export const updateStaff = await withAuth(_updateStaff, "staffManagement")



export async function fetchStaffById(id: string) {
    try {
        await connectToDB();
        // Password hash is never returned (this action is callable from the browser).
        const user = await Staff.findById(id).select("-password")

        if (!user) return null

        return JSON.parse(JSON.stringify(user))

    } catch (error) {
        console.log("error while fetching staff by id", error);
        throw error;
    }

}

async function _fetchAllStaffs(user: User) {
    try {
        if (!user) throw new Error("User not authenticated")

        await connectToDB();
        // Never send password hashes to the browser (also not inside createdBy).
        const staffs = await Staff.find({}).select("-password")
            .populate("department")
            .populate("createdBy", "fullName username")
            .sort({ createdAt: -1 })

        if (staffs.length === 0) return []

        return JSON.parse(JSON.stringify(staffs))

    } catch (error) {
        console.log("error while fetching all staffs", error);
        throw error;
    }
}
export const fetchAllStaffs = await withAuth(_fetchAllStaffs)


export async function loginStaff(values: LoginProps) {
    try {
        const { username, password, rememberMe } = values;

        await connectToDB();

        const user = await Staff.findOne({ username })


        if (!user) throw new Error(`user not found`);

        const isPasswordValid = await compare(password, user.password);
        if (!isPasswordValid) throw new Error("Invalid password");

        const userId = user._id.toString();
        const role = user.role

        await login(userId, role, rememberMe)

        return JSON.parse(JSON.stringify(user));



    } catch (error) {
        console.log("error while login user", error);
        throw error;
    }
}



async function _getStaffStatistics(user: User) {
    try {
        if (!user) throw new Error("User not authenticated")

        const allStaff = await Staff.find({ del_flag: false });

        const totalStaff = allStaff.length;

        const doctors = allStaff.filter((staff) => staff.role.toLowerCase() === "doctor");
        const supportStaff = allStaff.filter((staff) => staff.role.toLowerCase() !== "doctor");
        const onLeave = allStaff.filter((staff) => staff.onLeave);

        // Count specializations
        const countBySpecialization = (staffList: typeof allStaff) => {
            const counts: Record<string, number> = {};
            staffList.forEach((s) => {
                const spec = s.specialization || s.role || "Unknown";
                counts[spec] = (counts[spec] || 0) + 1;
            });
            return Object.entries(counts)
                .map(([key, val]) => `${val} ${key}${val > 1 ? "s" : ""}`)
                .join(", ");
        };

        const doctorsChange = countBySpecialization(doctors);
        const supportStaffChange = countBySpecialization(supportStaff);

        const onLeaveChange = onLeave.length > 0 && onLeave[0].updatedAt
            ? `Returns ${new Date(onLeave[0].updatedAt as string | number | Date).toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
            })}`
            : "No one on leave";

        return [
            { title: "Total Staff", value: `${totalStaff}`, change: `+${totalStaff} this month` }, // You can make this dynamic with a date filter
            { title: "Doctors", value: `${doctors.length}`, change: doctorsChange },
            { title: "Support Staff", value: `${supportStaff.length}`, change: supportStaffChange },
            { title: "On Leave", value: `${onLeave.length}`, change: onLeaveChange },
        ];
    } catch (error) {
        console.error("Error fetching staff statistics:", error);
        throw error;
    }
};

export const getStaffStatistics = await withAuth(_getStaffStatistics)




async function _deleteStaff(user: User, id: string) {
    try {
        if (!user) throw new Error("User not authenticated")

        await connectToDB()

        const staff = await Staff.findById(id)

        if (!staff) {
            return actionError("This staff member no longer exists. Refresh the page.");
        }

        // Returned (not thrown) so the screen can show the reason in production.
        if (isSystemAdmin(staff)) {
            return actionError("The System Administrator account cannot be deleted.");
        }
        if (String(staff._id) === String(user._id)) {
            return actionError("You cannot delete your own account while signed in to it.");
        }

        await deleteDocument({
            actionType: 'STAFF_DELETED',
            documentId: staff._id,
            collectionName: 'Staff',
            userId: `${user?._id}`,
            trashMessage: `"${staff.fullName}" (ID: ${id}) was moved to trash by ${user.fullName}.`,
            historyMessage: `User ${user.fullName} deleted "${staff.fullName}" (ID: ${id}) on ${new Date().toLocaleString()}.`,
        });

        return { success: true, message: "Staff deleted successfully" };
    } catch (error) {
        console.log("error while deleting staff", error)
        throw error;
    }
}

export const deleteStaff = await withAuth(_deleteStaff, "staffManagement")