import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { SalesPaymentMethod } from '@/types/schema';

export interface PosCartItem {
  batchId: string;
  medicineName: string;
  batchNumber: string;
  rackLocation: string;
  unitPrice: number;
  quantity: number;
  maxAvailable: number;
}

interface PosCartState {
  items: PosCartItem[];
  discountAmount: number;
  taxAmount: number;
  paymentMethod: SalesPaymentMethod;
  selectedPatientId: string;
  selectedEPrescriptionId: string;
}

const initialState: PosCartState = {
  items: [],
  discountAmount: 0,
  taxAmount: 0,
  paymentMethod: 'CASH',
  selectedPatientId: '',
  selectedEPrescriptionId: '',
};

const posCartSlice = createSlice({
  name: 'posCart',
  initialState,
  reducers: {
    addToCart(state, action: PayloadAction<Omit<PosCartItem, 'quantity'> & { quantity?: number }>) {
      const incomingQty = action.payload.quantity ?? 1;
      const existing = state.items.find((item) => item.batchId === action.payload.batchId);
      if (existing) {
        existing.quantity = Math.min(existing.maxAvailable, existing.quantity + incomingQty);
      } else if (action.payload.maxAvailable > 0) {
        state.items.push({
          ...action.payload,
          quantity: Math.min(action.payload.maxAvailable, Math.max(1, incomingQty)),
        });
      }
    },
    updateQuantity(state, action: PayloadAction<{ batchId: string; quantity: number }>) {
      const target = state.items.find((item) => item.batchId === action.payload.batchId);
      if (!target) return;
      if (action.payload.quantity <= 0) {
        state.items = state.items.filter((item) => item.batchId !== action.payload.batchId);
      } else {
        target.quantity = Math.min(target.maxAvailable, action.payload.quantity);
      }
    },
    removeFromCart(state, action: PayloadAction<string>) {
      state.items = state.items.filter((item) => item.batchId !== action.payload);
    },
    setDiscount(state, action: PayloadAction<number>) {
      state.discountAmount = Math.max(0, action.payload);
    },
    setTax(state, action: PayloadAction<number>) {
      state.taxAmount = Math.max(0, action.payload);
    },
    setPaymentMethod(state, action: PayloadAction<SalesPaymentMethod>) {
      state.paymentMethod = action.payload;
    },
    setPatient(state, action: PayloadAction<string>) {
      state.selectedPatientId = action.payload;
    },
    setEPrescription(state, action: PayloadAction<string>) {
      state.selectedEPrescriptionId = action.payload;
    },
    clearCart(state) {
      state.items = [];
      state.discountAmount = 0;
      state.taxAmount = 0;
      state.selectedPatientId = '';
      state.selectedEPrescriptionId = '';
    },
  },
});

export const {
  addToCart,
  updateQuantity,
  removeFromCart,
  setDiscount,
  setTax,
  setPaymentMethod,
  setPatient,
  setEPrescription,
  clearCart,
} = posCartSlice.actions;

export default posCartSlice.reducer;
