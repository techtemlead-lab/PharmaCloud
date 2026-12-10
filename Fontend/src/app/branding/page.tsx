'use client';

import { ExternalLink, Globe, Save } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getEffectivePortalRole } from '@/lib/rbac';
import { getTenantStorefrontUrl } from '@/lib/subdomain';
import { useAppSelector } from '@/store';
import {
  useGetTenantsQuery,
  useUpdateMyWorkspaceMutation,
} from '@/store/api/pharmacyApi';

export default function BrandingPage() {
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const activeTenantId = useAppSelector((state) => state.workspace.activeTenantId);

  const { data: tenants = [] } = useGetTenantsQuery();
  const [selectedTenantId, setSelectedTenantId] = useState('');

  const targetTenant =
    tenants.find((t) => t.id === (selectedTenantId || activeTenantId)) ?? tenants[0];

  const [pharmacyName, setPharmacyName] = useState('');
  const [slugSubdomain, setSlugSubdomain] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [drugLicenseNo, setDrugLicenseNo] = useState('');
  const [tagline, setTagline] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  const [updateMyWorkspace, { isLoading: saving }] = useUpdateMyWorkspaceMutation();

  useEffect(() => {
    if (!targetTenant) return;
    setPharmacyName(targetTenant.pharmacy_name || '');
    setSlugSubdomain(targetTenant.slug_subdomain || '');
    setOwnerPhone(targetTenant.owner_phone || '');
    setDrugLicenseNo(targetTenant.drug_license_no || '');
    setTagline(targetTenant.tagline || '');
    setLogoUrl(targetTenant.logo_url || '');
  }, [targetTenant]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await updateMyWorkspace({
        pharmacy_name: pharmacyName.trim(),
        slug_subdomain: slugSubdomain.trim().toLowerCase(),
        owner_phone: ownerPhone.trim(),
        drug_license_no: drugLicenseNo.trim(),
        tagline: tagline.trim(),
        logo_url: logoUrl.trim(),
      }).unwrap();
      toast.success('Subdomain & storefront branding updated.');
    } catch {
      toast.error('Failed to update workspace branding. Note: only tenant staff can edit their own workspace.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="info">Workspace Identity</Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Subdomain &amp; Branding</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Configure your public pharmacy storefront URL, tagline, drug license badge, and logo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && tenants.length > 0 && (
            <select
              value={targetTenant?.id ?? ''}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium dark:border-slate-800 dark:bg-slate-900"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.pharmacy_name}
                </option>
              ))}
            </select>
          )}
          {targetTenant && (
            <a
              href={getTenantStorefrontUrl(targetTenant.slug_subdomain)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Button variant="outline" size="sm">
                <Globe className="h-4 w-4" />
                Preview Storefront
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </a>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Storefront &amp; Subdomain Profile</CardTitle>
          <CardDescription>
            Public portal URL:{' '}
            <span className="font-mono text-teal-600 dark:text-teal-400">
              {getTenantStorefrontUrl(slugSubdomain || 'your-pharmacy')}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Pharmacy Display Name</label>
              <Input
                value={pharmacyName}
                onChange={(e) => setPharmacyName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Subdomain Slug</label>
              <Input
                value={slugSubdomain}
                onChange={(e) => setSlugSubdomain(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Support Phone</label>
              <Input value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Drug License Number</label>
              <Input value={drugLicenseNo} onChange={(e) => setDrugLicenseNo(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Storefront Tagline</label>
              <Input
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="24/7 Authentic Medicines & Telemedicine Care"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Logo Image URL</label>
              <Input
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" disabled={saving || isSuperAdmin}>
                <Save className="h-4 w-4" />
                {isSuperAdmin
                  ? 'Tenant Owners Edit Own Storefront'
                  : saving
                  ? 'Saving...'
                  : 'Save Branding'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
