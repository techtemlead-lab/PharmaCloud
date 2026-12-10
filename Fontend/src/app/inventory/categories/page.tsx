'use client';

import { FolderTree } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAppSelector } from '@/store';
import {
  useCreateMedicineCategoryMutation,
  useGetMedicineCategoriesQuery,
  useGetMedicinesQuery,
} from '@/store/api/pharmacyApi';

export default function CategoriesPage() {
  const { activeTenantId } = useAppSelector((state) => state.workspace);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  const { data: tenantCategories = [] } = useGetMedicineCategoriesQuery(activeTenantId);
  const { data: tenantMedicines = [] } = useGetMedicinesQuery(activeTenantId);
  const [createCategory, { isLoading: isSavingCat }] = useCreateMedicineCategoryMutation();

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) {
      toast.error('Category name is required.');
      return;
    }
    try {
      const cat = await createCategory({
        tenant: activeTenantId,
        name: catName.trim(),
        description: catDesc.trim(),
      }).unwrap();
      toast.success(`Category "${cat.name}" created.`);
      setCatName('');
      setCatDesc('');
    } catch {
      toast.error('Failed to create category.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Badge variant="info">Taxonomy &amp; Storefront Groups</Badge>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
          <FolderTree className="h-6 w-6 text-teal-600" />
          Medicine Categories
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Organize medicines into therapeutic categories for POS filtering, storefront browsing, and inventory reporting.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle className="text-base">Add Medicine Category</CardTitle>
            <CardDescription>Group medicines for POS, Storefront &amp; Stock reports</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateCategory} className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="cat-name">Category Name</Label>
                <Input
                  id="cat-name"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="e.g. Pediatric Syrup"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cat-desc">Description</Label>
                <Input
                  id="cat-desc"
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="Infant & children suspension medications"
                />
              </div>
              <Button type="submit" className="w-full" disabled={isSavingCat}>
                {isSavingCat ? 'Saving...' : 'Create Category'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle>Medicine Categories ({tenantCategories.length})</CardTitle>
            <CardDescription>Categories configured for the active pharmacy workspace</CardDescription>
          </CardHeader>
          <CardContent>
            {tenantCategories.length === 0 ? (
              <p className="text-sm text-slate-500">No categories configured yet.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {tenantCategories.map((cat) => {
                  const count = tenantMedicines.filter((m) => m.category === cat.id).length;
                  return (
                    <div
                      key={cat.id}
                      className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between">
                        <p className="font-semibold">{cat.name}</p>
                        <Badge variant="outline">{count} items</Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {cat.description || 'No description provided'}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
