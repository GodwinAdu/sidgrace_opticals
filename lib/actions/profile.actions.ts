"use server"

/**
 * "My profile" actions. Every function acts ONLY on the signed-in staff member
 * (user._id from the session); there is no id argument a client could tamper with.
 * Results are returned as { success, error? } instead of thrown so the page can show
 * the reason (production builds hide thrown server-action messages).
 */
import { compare, hash } from "bcryptjs";
import { revalidatePath } from "next/cache";
import { connectToDB } from "../mongoose";
import Staff from "../models/staff.models";
import Department from "../models/department.models";
import History from "../models/history.models";
import { User, withAuth } from "../helpers/auth";
import { clearUserCache } from "../helpers/user.actions";

export interface MyProfile {
    _id: string;
    fullName: string;
    email: string;
    phone: string;
    username: string;
    role: string;
    departmentName: string | null;
    specialization: string;
    licenseNumber: string;
    gender: string;
    dateOfBirth: string | null;
    address: string;
    city: string;
    state: string;
    zipCode: string;
    country: string;
    bio: string;
    startDate: string | null;
    lastLogin: string | null;
    requirePasswordChange: boolean;
    passwordUpdatedAt: string | null;
}

export interface UpdateMyProfileInput {
    fullName: string;
    email: string;
    phone?: string;
    gender?: string;
    dateOfBirth?: string | null;
    address?: string;
    city?: string;
    state?: string;
    zipCode?: string;
    country?: string;
    bio?: string;
}

type Result = { success: true } | { success: false; error: string };

const GENDERS = ["male", "female", "other", "prefer-not-to-say"];
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function _getMyProfile(user: User): Promise<MyProfile | null> {
    if (!user) return null;
    await connectToDB();
    const staff = await Staff.findById(user._id).select("-password").lean<Record<string, any>>();
    if (!staff) return null;

    let departmentName: string | null = null;
    if (staff.department && /^[a-f0-9]{24}$/i.test(String(staff.department))) {
        const dept = await Department.findById(staff.department).select("name").lean<{ name?: string }>();
        departmentName = dept?.name ?? null;
    } else if (staff.department) {
        departmentName = String(staff.department);
    }

    const lastPasswordChange = await History.findOne({ entityId: staff._id, actionType: "STAFF_PASSWORD_CHANGED" })
        .sort({ createdAt: -1 }).select("createdAt").lean<{ createdAt?: Date }>();

    return {
        _id: String(staff._id),
        fullName: staff.fullName ?? "",
        email: staff.email ?? "",
        phone: staff.phone ?? "",
        username: staff.username ?? "",
        role: staff.role ?? "",
        departmentName,
        specialization: staff.specialization ?? "",
        licenseNumber: staff.licenseNumber ?? "",
        gender: staff.gender ?? "prefer-not-to-say",
        dateOfBirth: iso(staff.dateOfBirth),
        address: staff.address ?? "",
        city: staff.city ?? "",
        state: staff.state ?? "",
        zipCode: staff.zipCode ?? "",
        country: staff.country ?? "",
        bio: staff.bio ?? "",
        startDate: iso(staff.startDate),
        lastLogin: iso(staff.lastLogin),
        requirePasswordChange: !!staff.requirePasswordChange,
        passwordUpdatedAt: iso(lastPasswordChange?.createdAt),
    };
}
export const getMyProfile = await withAuth(_getMyProfile);

async function _updateMyProfile(user: User, values: UpdateMyProfileInput): Promise<Result> {
    try {
        if (!user) return { success: false, error: "You are not signed in" };
        await connectToDB();

        const fullName = str(values?.fullName, 120);
        const email = str(values?.email, 200).toLowerCase();
        const phone = str(values?.phone, 30);
        if (fullName.length < 2) return { success: false, error: "Full name must be at least 2 characters" };
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { success: false, error: "Please enter a valid email address" };

        // Email/phone must not belong to ANOTHER staff member.
        const [emailClash, phoneClash] = await Promise.all([
            Staff.findOne({ email, _id: { $ne: user._id } }).select("_id"),
            phone ? Staff.findOne({ phone, _id: { $ne: user._id } }).select("_id") : null,
        ]);
        if (emailClash) return { success: false, error: "That email is already used by another staff member" };
        if (phoneClash) return { success: false, error: "That phone number is already used by another staff member" };

        // Only personal fields. Role, department, username, status and license are
        // managed by an administrator under Manage Staff.
        const updates: Record<string, unknown> = {
            fullName,
            email,
            phone,
            address: str(values.address),
            city: str(values.city, 100),
            state: str(values.state, 100),
            zipCode: str(values.zipCode, 20),
            country: str(values.country, 100),
            bio: str(values.bio, 1000),
            modifiedBy: user._id,
            mod_flag: true,
        };
        if (values.gender && GENDERS.includes(values.gender)) updates.gender = values.gender;
        if (values.dateOfBirth) {
            const d = new Date(values.dateOfBirth);
            if (Number.isNaN(d.getTime()) || d > new Date()) return { success: false, error: "Please enter a valid date of birth" };
            updates.dateOfBirth = d;
        }

        const staff = await Staff.findByIdAndUpdate(user._id, { $set: updates }, { new: true, runValidators: true });
        if (!staff) return { success: false, error: "Your account could not be found" };

        await History.create({
            actionType: "STAFF_PROFILE_UPDATED",
            details: { itemId: staff._id, updatedAt: new Date() },
            message: `${staff.fullName} updated their own profile on ${new Date().toLocaleString()}.`,
            performedBy: user._id,
            entityId: staff._id,
            entityType: "STAFF",
        }).catch((e) => console.error("Could not record profile history:", e));

        // The session caches the staff record for 15 minutes: refresh it now so the
        // new name/email shows immediately in the sidebar.
        await clearUserCache(String(user._id));
        revalidatePath("/dashboard", "layout");
        return { success: true };
    } catch (error) {
        console.error("Error updating own profile:", error);
        if ((error as { code?: number })?.code === 11000) return { success: false, error: "That email is already in use" };
        return { success: false, error: "Could not save your profile. Please try again." };
    }
}
export const updateMyProfile = await withAuth(_updateMyProfile);

/** Same rules as when an administrator creates a staff account. */
function passwordProblem(pw: string): string | null {
    if (pw.length < 8) return "New password must be at least 8 characters";
    if (!/[A-Z]/.test(pw)) return "New password must contain an uppercase letter";
    if (!/[a-z]/.test(pw)) return "New password must contain a lowercase letter";
    if (!/[0-9]/.test(pw)) return "New password must contain a number";
    if (!/[^A-Za-z0-9]/.test(pw)) return "New password must contain a special character";
    if (pw.length > 128) return "New password is too long";
    return null;
}

async function _changeMyPassword(user: User, input: { currentPassword: string; newPassword: string }): Promise<Result> {
    try {
        if (!user) return { success: false, error: "You are not signed in" };
        const currentPassword = typeof input?.currentPassword === "string" ? input.currentPassword : "";
        const newPassword = typeof input?.newPassword === "string" ? input.newPassword : "";
        if (!currentPassword) return { success: false, error: "Please enter your current password" };

        const problem = passwordProblem(newPassword);
        if (problem) return { success: false, error: problem };

        await connectToDB();
        const staff = await Staff.findById(user._id).select("password fullName");
        if (!staff) return { success: false, error: "Your account could not be found" };

        const ok = await compare(currentPassword, staff.password);
        if (!ok) return { success: false, error: "Your current password is incorrect" };
        if (await compare(newPassword, staff.password)) {
            return { success: false, error: "The new password must be different from your current password" };
        }

        staff.password = await hash(newPassword, 10);
        (staff as unknown as { requirePasswordChange: boolean }).requirePasswordChange = false;
        await staff.save();

        await History.create({
            actionType: "STAFF_PASSWORD_CHANGED",
            details: { itemId: staff._id, changedAt: new Date() },
            message: `${staff.fullName} changed their password on ${new Date().toLocaleString()}.`,
            performedBy: user._id,
            entityId: staff._id,
            entityType: "STAFF",
        }).catch((e) => console.error("Could not record password history:", e));

        await clearUserCache(String(user._id));
        return { success: true };
    } catch (error) {
        console.error("Error changing own password:", error);
        return { success: false, error: "Could not change your password. Please try again." };
    }
}
export const changeMyPassword = await withAuth(_changeMyPassword);
