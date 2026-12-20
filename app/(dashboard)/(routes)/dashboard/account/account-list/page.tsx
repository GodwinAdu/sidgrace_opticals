import { Separator } from '@/components/ui/separator'
import React from 'react'
import { ChartAccountModal } from './_components/AccountModal'
import { columns } from './_components/column'

import { DataTable } from '@/components/table/data-table'
import { listChartAccounts } from '@/lib/actions/accounting/chart-account.actions'
import Heading from '@/app/components/Heading'

const page = async () => {
    // Show accounts in standard chart order (assets, liabilities, equity,
    // revenue, expenses), then by code.
    const typeOrder: Record<string, number> = { asset: 1, liability: 2, equity: 3, revenue: 4, expense: 5 }
    const accounts = [...((await listChartAccounts()) || [])].sort(
        (a: { type?: string; code?: string }, b: { type?: string; code?: string }) =>
            (typeOrder[a.type ?? ''] ?? 9) - (typeOrder[b.type ?? ''] ?? 9) ||
            String(a.code ?? '').localeCompare(String(b.code ?? ''), undefined, { numeric: true }),
    )
    const isEmpty = accounts.length === 0

    return (
        <>
            <div className="flex justify-between items-center">
                <Heading
                    title="Chart of Accounts"
                    description="Define the asset, liability, equity, revenue and expense accounts your reports are built from."
                />
                <ChartAccountModal isEmpty={isEmpty} />
            </div>
            <Separator />

            <DataTable searchKey="name" columns={columns} data={accounts} pageSize={200} />
        </>
    )
}

export default page