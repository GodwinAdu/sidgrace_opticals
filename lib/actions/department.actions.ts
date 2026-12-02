"use server"

import { revalidatePath } from "next/cache";
import { connectToDB } from "../mongoose"
import Department from '../models/department.models';
import History from "../models/history.models";
import { User, withAuth } from '../helpers/auth';
import { deleteDocument } from "./trash.actions";
import { actionError } from "../helpers/action-error";


async function _createDepartment(user: User, values: { name: string }) {
    try {
        const { name } = values

        if (!user) throw new Error('User not authenticated');

        await connectToDB();

        const cleanName = typeof name === "string" ? name.trim() : "";
        if (cleanName.length < 2) return actionError("Department name must be at least 2 characters.");

        const existingDepartment = await Department.findOne({
            name: { $regex: `^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
        });

        if (existingDepartment) {
            return actionError(`A department called "${existingDepartment.name}" already exists.`);
        }

        const department = new Department({
            name: cleanName,
            createdBy: user?._id,
            action_type: "created",
        });

        const history = new History({
            actionType: 'DEPARTMENT_CREATED', // Use a relevant action type
            details: {
                itemId: department._id,
                deletedAt: new Date(),
            },
            message: `${user.fullName} created new department with (ID: ${department._id}) on ${new Date().toLocaleString()}.`,
            performedBy: user._id, // User who performed the action,
            entityId: department._id,  // The ID of the deleted unit
            entityType: 'DEPARTMENT',  // The type of the entity
        });

        await Promise.all([
            department.save(),
            history.save()
        ]);

    } catch (error) {
        console.log("unable to create new department", error)
        throw error;
    }
}

export const createDepartment = await withAuth(_createDepartment)

async function _fetchDepartmentById(user: User, id: string) {
    try {
        if (!user) throw new Error('User not authenticated');

        await connectToDB();
        const department = await Department.findById(id)

        if (!department) {
            console.log("department doesn't exist")
        }
        return JSON.parse(JSON.stringify(department));
    } catch (error) {
        console.log("unable to fetch department", error);
        throw error;
    }
}

export const fetchDepartmentById = await withAuth(_fetchDepartmentById)


async function _getAllDepartments(user: User) {
    try {

        if (!user) throw new Error('user not logged in');

        await connectToDB();

        const departments = await Department.find({})
            .populate("createdBy", "fullName")
            .exec()

        if (!departments || departments.length === 0) {

            console.log("departments don't exist");

            return []; // or throw an error if you want to handle it differently
        }

        return JSON.parse(JSON.stringify(departments));

    } catch (error) {
        console.error("Error fetching Departments:", error);
        throw error; // throw the error to handle it at a higher Day if needed
    }
}

export const getAllDepartments = await withAuth(_getAllDepartments)

interface UpdateDepartmentProps {
    name: string;
    description?: string;
}

/**
 * Updates a department's name/description. Returns { success, error? } instead of
 * throwing so the form can show the reason (production hides thrown messages).
 */
async function _updateDepartment(user:User,departmentId: string, values: UpdateDepartmentProps, path?: string) {
    try {

        if (!user) throw new Error('User not authenticated');

        await connectToDB();

        const name = typeof values?.name === "string" ? values.name.trim() : "";
        if (name.length < 2) return { success: false as const, error: "Name must be at least 2 characters" };

        // Same name as ANOTHER department is not allowed; keeping its own name is fine.
        const clash = await Department.findOne({
            _id: { $ne: departmentId },
            name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
        }).select("_id");
        if (clash) return { success: false as const, error: `A department named "${name}" already exists` };

        // Only these fields can be edited (never createdBy, employees, flags...).
        const newValues: Record<string, unknown> = {
            name,
            mod_flag: true,
            modifiedBy: user._id,
            action_type: "updated",
        }
        if (typeof values.description === "string") newValues.description = values.description.trim();

        const updatedDepartment = await Department.findByIdAndUpdate(
            departmentId,
            { $set: newValues },
            { new: true, runValidators: true }
        );

        if (!updatedDepartment) return { success: false as const, error: "Department not found" };

        await History.create({
            actionType: 'DEPARTMENT_UPDATED',
            details: { itemId: updatedDepartment._id, updatedAt: new Date() },
            message: `${user.fullName} updated department "${updatedDepartment.name}" (ID: ${updatedDepartment._id}) on ${new Date().toLocaleString()}.`,
            performedBy: user._id,
            entityId: updatedDepartment._id,
            entityType: 'DEPARTMENT',
        }).catch((e) => console.error("Could not record department history:", e));

        if (path) revalidatePath(path)
        revalidatePath("/dashboard/manage-user/department")

        return { success: true as const, department: JSON.parse(JSON.stringify(updatedDepartment)) };
    } catch (error) {
        console.error("Error updating department:", error);
        return { success: false as const, error: error instanceof Error ? error.message : "Could not update department" };
    }
}

export const updateDepartment = await withAuth(_updateDepartment)
async function _deleteDepartment(user:User,id:string) {
    try {
        if (!user) throw new Error("User not authenticated")

        await connectToDB()

        const department = await Department.findById(id)

        if (!department || !department._id) {
            throw new Error("Department not found or missing _id");
        }

        await deleteDocument({
            actionType: 'DEPARTMENT_DELETED',
            documentId: department._id.toString(),
            collectionName: 'department',
            userId: `${user?._id}`,
            trashMessage: `"${department.name}" (ID: ${id}) was moved to trash by ${user.fullName}.`,
            historyMessage: `User ${user.fullName} deleted "${department.name}" (ID: ${id}) on ${new Date().toLocaleString()}.`,
        });

        return { success: true, message: "Department deleted successfully" };
    } catch (error) {
        console.log("error while deleting department", error)
        throw error;
    }

}

export const deleteDepartment = await withAuth(_deleteDepartment)

