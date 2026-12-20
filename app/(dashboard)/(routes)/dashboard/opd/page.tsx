import React from 'react'
import Link from 'next/link'
import { OpdPatientManagement } from './_components/OpdForm'
import { Separator } from '@/components/ui/separator'
import { AttendanceDialog } from './_components/view-attendance'
import { getAllAttendances } from '@/lib/actions/attendance.actions'
import { Button } from '@/components/ui/button'
import { UserPlus } from 'lucide-react'

const page = async() => { 
  const attendances = await getAllAttendances()
  return (
    <main className="min-h-screen bg-background py-6 px-4 md:px-6">
      <div className="max-w-7xl mx-auto">
        <div className="flex justify-between items-start sm:items-center gap-3">
          <div className="">
            <h1 className="text-2xl md:text-3xl font-bold mb-2"> OPD</h1>
            <p className="text-muted-foreground mb-6">Patient Visit Management System</p>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* Quick shortcut: register a new patient without leaving OPD */}
            <Button asChild variant="outline" className="gap-2">
              <Link href="/dashboard/manage-patient/patients">
                <UserPlus className="h-4 w-4" />
                New Patient
              </Link>
            </Button>
            <AttendanceDialog data={attendances} />
          </div>
        </div>
        <Separator />
        <div className="py-4">
          <OpdPatientManagement initialAttendances={attendances} />
        </div>
      </div>
    </main>
  )
}

export default page