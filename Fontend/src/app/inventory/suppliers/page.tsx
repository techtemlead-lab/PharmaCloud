'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { Truck } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAppSelector } from '@/store';
import {
  useCreateSupplierMutation,
  useGetSuppliersQuery,
} from '@/store/api/pharmacyApi';
import type { Supplier } from '@/types/schema';

export default function SuppliersPage() {
  const { activeTenantId } = useAppSelector((state) => state.workspace);
  const [companyName, setCompanyName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');

  const { data: tenantSuppliers = [] } = useGetSuppliersQuery(activeTenantId);
  const [createSupplier, { isLoading: isSavingSup }] = useCreateSupplierMutation();

  const handleCreateSupplier = async (e: FormEvent) => {
    e.preventDefault();
    if (!companyName.trim() || !supplierPhone.trim()) {
      toast.error('Company name and phone are required.');
      return;
    }
    try {
      const sup = await createSupplier({
        tenant: activeTenantId,
        company_name: companyName.trim(),
        contact_person: contactPerson.trim(),
        phone: supplierPhone.trim(),
        address: supplierAddress.trim(),
      }).unwrap();
      toast.success(`Added supplier ${sup.company_name}.`);
      setCompanyName('');
      setContactPerson('');
      setSupplierPhone('');
      setSupplierAddress('');
    } catch {
      toast.error('Failed to add supplier.');
    }
  };

  const supplierColumns = useMemo<ColumnDef<Supplier, unknown>[]>(
    () => [
      {
        accessorKey: 'company_name',
        header: 'Supplier Company',
        cell: ({ row }) => <span className="font-semibold">{row.original.company_name}</span>,
      },
      {
        accessorKey: 'contact_person',
        header: 'Contact Person',
        cell: ({ row }) => <span className="text-xs">{row.original.contact_person || '—'}</span>,
      },
      {
        accessorKey: 'phone',
        header: 'Phone',
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.phone}</span>,
      },
      {
        accessorKey: 'address',
        header: 'Address',
        cell: ({ row }) => (
          <span className="text-xs text-slate-500">{row.original.address || '—'}</span>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      <div>
        <Badge variant="info">Procurement &amp; Depots</Badge>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Truck className="h-6 w-6 text-teal-600" />
          Medicine Suppliers
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage pharmaceutical wholesalers, distributor representatives, and depot contacts.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle className="text-base">Add Medicine Supplier</CardTitle>
            <CardDescription>Register wholesalers and depot contacts</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateSupplier} className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="sup-name">Company Name</Label>
                <Input
                  id="sup-name"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Renata Depot"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sup-person">Contact Person</Label>
                <Input
                  id="sup-person"
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="Hasibul Islam"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sup-phone">Phone</Label>
                <Input
                  id="sup-phone"
                  value={supplierPhone}
                  onChange={(e) => setSupplierPhone(e.target.value)}
                  placeholder="+88018..."
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sup-addr">Address</Label>
                <Input
                  id="sup-addr"
                  value={supplierAddress}
                  onChange={(e) => setSupplierAddress(e.target.value)}
                  placeholder="Mirpur Depot, Dhaka"
                />
              </div>
              <Button type="submit" className="w-full" disabled={isSavingSup}>
                {isSavingSup ? 'Saving...' : 'Add Supplier'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle>Supplier Directory ({tenantSuppliers.length})</CardTitle>
            <CardDescription>Wholesalers supplying the active pharmacy</CardDescription>
          </CardHeader>
          <CardContent>
            <DataTable
              columns={supplierColumns}
              data={tenantSuppliers}
              searchPlaceholder="Search suppliers..."
              exportFilename="pharmacy-suppliers"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
