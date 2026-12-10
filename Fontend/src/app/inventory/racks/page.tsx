'use client';

import { Boxes, MapPin } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAppSelector } from '@/store';
import {
  useCreateRackMutation,
  useGetRacksQuery,
  useGetStockBatchesQuery,
} from '@/store/api/pharmacyApi';

export default function PhysicalRacksPage() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const [rackCode, setRackCode] = useState('');
  const [shelfLevel, setShelfLevel] = useState('');
  const [boxBinCode, setBoxBinCode] = useState('');
  const [zoneLabel, setZoneLabel] = useState('');

  const { data: tenantRacks = [] } = useGetRacksQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: tenantBatches = [] } = useGetStockBatchesQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const [createRack, { isLoading: isSavingRack }] = useCreateRackMutation();

  const handleCreateRack = async (e: FormEvent) => {
    e.preventDefault();
    if (!rackCode.trim() || !shelfLevel.trim()) {
      toast.error('Rack code and shelf level are required.');
      return;
    }
    try {
      const rack = await createRack({
        tenant: activeTenantId,
        branch: activeBranchId || 'b-dc-main',
        rack_code: rackCode.trim().toUpperCase(),
        shelf_level: shelfLevel.trim().toUpperCase(),
        box_bin_code: boxBinCode.trim().toUpperCase(),
        zone_label: zoneLabel.trim(),
      }).unwrap();
      toast.success(`Mapped rack bin ${rack.location_label}.`);
      setRackCode('');
      setShelfLevel('');
      setBoxBinCode('');
      setZoneLabel('');
    } catch {
      toast.error('Failed to create rack mapping.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Badge variant="info">Warehouse Shelving</Badge>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Boxes className="h-6 w-6 text-teal-600" />
          Physical Racks
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Map hierarchical Rack / Shelf / Bin storage coordinates for rapid POS counter picking.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle className="text-base">Map New Rack / Shelf / Bin</CardTitle>
            <CardDescription>Create hierarchical storage codes for faster POS picking</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateRack} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="rk-code">Rack</Label>
                  <Input
                    id="rk-code"
                    value={rackCode}
                    onChange={(e) => setRackCode(e.target.value)}
                    placeholder="R3"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-shelf">Shelf</Label>
                  <Input
                    id="rk-shelf"
                    value={shelfLevel}
                    onChange={(e) => setShelfLevel(e.target.value)}
                    placeholder="S2"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-bin">Bin</Label>
                  <Input
                    id="rk-bin"
                    value={boxBinCode}
                    onChange={(e) => setBoxBinCode(e.target.value)}
                    placeholder="B4"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rk-zone">Zone Label</Label>
                <Input
                  id="rk-zone"
                  value={zoneLabel}
                  onChange={(e) => setZoneLabel(e.target.value)}
                  placeholder="Cold Chain / Pediatric"
                />
              </div>
              <Button type="submit" className="w-full" disabled={isSavingRack}>
                {isSavingRack ? 'Saving...' : 'Create Rack Location'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-8">
          {tenantRacks.length === 0 ? (
            <Card className="sm:col-span-2">
              <CardContent className="p-6 text-sm text-slate-500">
                No physical racks mapped for this branch yet.
              </CardContent>
            </Card>
          ) : (
            tenantRacks.map((rack) => {
              const rackBatches = tenantBatches.filter((b) => b.rack === rack.id);
              const totalUnits = rackBatches.reduce((sum, b) => sum + b.available_qty, 0);
              return (
                <Card key={rack.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="flex items-center gap-2 font-mono text-base text-teal-700 dark:text-teal-300">
                        <MapPin className="h-4 w-4" />
                        {rack.location_label}
                      </CardTitle>
                      <Badge variant="outline">{totalUnits} units</Badge>
                    </div>
                    <CardDescription>{rack.zone_label || 'General Storage'}</CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs text-slate-500">
                    Rack: <strong>{rack.rack_code}</strong> · Shelf:{' '}
                    <strong>{rack.shelf_level}</strong> · Bin:{' '}
                    <strong>{rack.box_bin_code || '—'}</strong> · {rackBatches.length} batches
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
