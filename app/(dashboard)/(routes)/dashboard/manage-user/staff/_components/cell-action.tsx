"use client"

import React, { useState } from "react"
import { Edit, Edit2, Eye, Loader2, MoreHorizontal } from "lucide-react"
import { useParams, useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

import Link from "next/link"

import useClientRole from "@/hooks/use-client-role"
import { toast } from "sonner"
import { DeleteDialog } from "@/app/components/delete-dialog"
import { deleteStaff } from "@/lib/actions/staff.actions"
import { friendlyError, isActionError } from "@/lib/helpers/action-error"


interface CellActionProps {
    data: IProduct
}



export const CellAction: React.FC<CellActionProps> = ({ data }) => {
    const router = useRouter()
    const [loading, setLoading] = useState(false)
    const { isLoading, role } = useClientRole()
    console.log(role, "testing role")

    const handleDelete = async (id: string) => {
        try {
            setLoading(true)
            const result = await deleteStaff(id)
            if (isActionError(result)) {
                toast.error("Staff not deleted", { description: result.error })
                return
            }
            router.refresh()

            toast.success("Staff deleted", {
                description: `${data?.fullName ?? "The staff member"} was moved to the trash.`,
            })
        } catch (error) {
            console.error("Delete error:", error)
            toast.error("Staff not deleted", {
                description: friendlyError(error),
            })
        } finally {
            setLoading(false)
        }
    }


    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-8 w-8 p-0">
                    <span className="sr-only">Open menu</span>
                    <MoreHorizontal className="h-4 w-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                {isLoading ? (
                    <DropdownMenuItem className="text-center items-center flex justify-center">
                        <Loader2 className="animate-spin h-4 w-4" />
                    </DropdownMenuItem>
                ) : (
                    <>

                        <DropdownMenuItem asChild>
                            <Link href={`/dashboard/manage-user/staff/${data?._id}`}>
                                <Edit2 className="mr-2 h-4 w-4" /> Edit
                            </Link>
                        </DropdownMenuItem>

                        {/* // )} */}
                        {/* {role?.deleteRole && ( */}
                        {data?.username === "admin" ? (
                            <DropdownMenuItem disabled className="text-xs">
                                System Administrator (cannot be deleted)
                            </DropdownMenuItem>
                        ) : (
                            <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="bg-red-500 hover:bg-red-800">
                                <DeleteDialog
                                    id={data?._id}
                                    onContinue={handleDelete}
                                    isLoading={loading}
                                />
                            </DropdownMenuItem>
                        )}
                        {/* )} */}
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

