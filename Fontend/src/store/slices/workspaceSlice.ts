import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { SEED_BRANCHES, SEED_TENANTS } from '@/lib/mock-data';

export type ActivePortal = 'OWNER' | 'SUPER_ADMIN' | 'DOCTOR' | 'PATIENT';

interface WorkspaceState {
  activeTenantId: string;
  activeBranchId: string;
  activePortal: ActivePortal;
  sidebarCollapsed: boolean;
}

const initialState: WorkspaceState = {
  activeTenantId: SEED_TENANTS[0].id,
  activeBranchId: SEED_BRANCHES[0].id,
  activePortal: 'OWNER',
  sidebarCollapsed: false,
};

const workspaceSlice = createSlice({
  name: 'workspace',
  initialState,
  reducers: {
    setActiveTenant(state, action: PayloadAction<{ tenantId: string; defaultBranchId?: string }>) {
      state.activeTenantId = action.payload.tenantId;
      state.activeBranchId = action.payload.defaultBranchId ?? '';
    },
    setActiveBranch(state, action: PayloadAction<string>) {
      state.activeBranchId = action.payload;
    },
    setActivePortal(state, action: PayloadAction<ActivePortal>) {
      state.activePortal = action.payload;
    },
    toggleSidebar(state) {
      state.sidebarCollapsed = !state.sidebarCollapsed;
    },
  },
});

export const { setActiveTenant, setActiveBranch, setActivePortal, toggleSidebar } =
  workspaceSlice.actions;

export default workspaceSlice.reducer;
