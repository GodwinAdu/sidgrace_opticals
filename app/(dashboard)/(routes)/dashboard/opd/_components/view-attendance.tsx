"use client"

import { useState } from "react"
import { format } from "date-fns"
import { Calendar, Info, MoreHorizontal, Search, Stethoscope } from "lucide-react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    DialogClose,
} from "@/components/ui/dialog"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { calculateAge } from "@/lib/utils"
import { EmptyState } from "./empty-state"
import useClientRole from "@/hooks/use-client-role"
import Link from "next/link"

// `getAllAttendances` returns rows shaped
// `{ _id, patient: <fullName string>, visitDate: <formatted "PPP" string>, status, ...rawDoc }`.
// `patientId` (when present via the raw spread) is only populated with
// `fullName` and may be `null` if the patient was deleted.
interface AttendanceRecord {
    _id: string
    patient: string
    visitDate: string
    date?: string
    status: "completed" | "waiting" | "in-progress" | "ongoing" | "cancelled"
    followUpDate?: string
    patientId?: { fullName?: string; dob?: string } | null
}

interface AttendanceDialogProps {
    data: AttendanceRecord[]
    isLoading?: boolean
}

const getStatusColor = (status: string) => {
    switch (status) {
        case "completed":
            return "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300"
        case "waiting":
            return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300"
        case "in-progress":
        case "ongoing":
            return "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300"
        case "cancelled":
            return "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300"
        default:
            return "bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-300"
    }
}

/** Three-dot action menu on each attendance row. */
function RowActions({ record, onClose }: { record: AttendanceRecord; onClose: () => void }) {
    const { role, isLoading } = useClientRole()

    // Don't render the menu at all while the role is loading or the user has
    // no actions available, so the column stays tidy.
    const canAttend = !isLoading && !!role?.attendantManagement

    if (!canAttend) return null

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7">
                    <MoreHorizontal className="h-4 w-4" />
                    <span className="sr-only">Actions</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuItem asChild onClick={onClose}>
                    <Link
                        href={`/dashboard/attendance/${record._id}`}
                        className="flex items-center gap-2"
                    >
                        <Stethoscope className="h-4 w-4" />
                        Attend To
                    </Link>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

export function AttendanceDialog({ data, isLoading = false }: AttendanceDialogProps) {
    const [searchTerm, setSearchTerm] = useState("")
    const [open, setOpen] = useState(false)

    const filteredData = data.filter((record) =>
        (record.patient ?? "").toLowerCase().includes(searchTerm.toLowerCase()),
    )

    const hasActions = true // column always reserved; RowActions hides itself when unused

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="outline">Today's Attendance</Button>
            </DialogTrigger>
            <DialogContent className="w-[96%] md:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>Today's Patient Attendance</DialogTitle>
                    <DialogDescription>View and manage today's patient visits and appointments</DialogDescription>
                </DialogHeader>

                <div className="relative mt-2">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search patients..."
                        className="pl-8"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>

                <div className="mt-4 max-h-[60vh] overflow-auto">
                    {isLoading ? (
                        <div className="flex flex-col items-center justify-center py-8">
                            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                            <p className="mt-2 text-sm text-muted-foreground">Loading attendance records...</p>
                        </div>
                    ) : filteredData.length > 0 ? (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Patient</TableHead>
                                    <TableHead>Visit Date</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Follow-up</TableHead>
                                    <TableHead className="w-10" />
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredData.map((record) => (
                                    <TableRow key={record._id}>
                                        <TableCell>
                                            <div className="flex items-center space-x-3">
                                                <Avatar className="h-8 w-8">
                                                    <AvatarImage
                                                        src={`/placeholder.svg?height=32&width=32&text=${record.patient?.charAt(0) ?? "?"}`}
                                                        alt={record.patient ?? "Patient"}
                                                    />
                                                    <AvatarFallback>{record.patient?.charAt(0) ?? "?"}</AvatarFallback>
                                                </Avatar>
                                                <div>
                                                    <div className="font-medium">{record.patient ?? "Unknown patient"}</div>
                                                    {record.patientId?.dob && (
                                                        <div className="text-sm text-muted-foreground">Age: {calculateAge(record.patientId.dob)}</div>
                                                    )}
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center space-x-2">
                                                <Calendar className="h-4 w-4 text-muted-foreground" />
                                                <span>{record.visitDate}</span>
                                            </div>
                                            {record.date && (
                                                <div className="text-sm text-muted-foreground">{format(new Date(record.date), "hh:mm a")}</div>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <Badge className={getStatusColor(record.status)}>
                                                {record.status
                                                    ? record.status.charAt(0).toUpperCase() + record.status.slice(1)
                                                    : "Unknown"}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            {record.followUpDate ? (
                                                <div className="text-sm">{format(new Date(record.followUpDate), "MMM dd, yyyy")}</div>
                                            ) : (
                                                <span className="text-muted-foreground">None</span>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <RowActions record={record} onClose={() => setOpen(false)} />
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    ) : (
                        <EmptyState
                            icon={Info}
                            title="No attendance records found"
                            description={
                                searchTerm
                                    ? "Try adjusting your search term"
                                    : "There are no patient visits scheduled for today"
                            }
                            className="py-12"
                        />
                    )}
                </div>

                <div className="flex justify-end">
                    <DialogClose asChild>
                        <Button variant="outline">Close</Button>
                    </DialogClose>
                </div>
            </DialogContent>
        </Dialog>
    )
}
