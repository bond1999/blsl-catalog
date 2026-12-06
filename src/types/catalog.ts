export type ColumnDataType = 'alphanumeric' | 'numeric' | 'text';
export type ThemeId =
  | 'light'
  | 'dark'
  | 'high_contrast'
  | 'sage'
  | 'purple'
  | 'yellow'
  | 'pink'
  | 'blue'
  | 'red'
  | 'orange';
  
export interface UISettings {
  uiScalePercent: number;
  keypadScalePercent: number;
  themeId: ThemeId;
  showQtySteppers: boolean;
  confirmDeletes: boolean;
  useCustomKeypad: boolean;
  keypadLocked: boolean;
  keypadDock: 'right' | 'left';
  gstOnAdditionalCharges: boolean; // NEW: apply % charges (GST) on Subtotal + Flat Charges
}

export const DEFAULT_UI_SETTINGS: UISettings = {
  uiScalePercent: 85,
  keypadScalePercent: 95,
  themeId: 'sage',
  showQtySteppers: true,
  confirmDeletes: true,
  useCustomKeypad: true,
  keypadLocked: true,
  keypadDock: 'right',
  gstOnAdditionalCharges: true,
};

export interface CustomColumnDef {
  name: string;
  defaultValue: string;
  dataType: ColumnDataType;
}

export type ChargeOperation =
  | 'PERCENT_ADD'
  | 'PERCENT_SUB'
  | 'FLAT_ADD'
  | 'FLAT_SUB'
  | 'MULTIPLY';

export interface StaticChargeTemplate {
  id: string;
  name: string;
  operation: ChargeOperation;
  defaultValue: number;
}

export interface AppliedStaticCharge {
  uid: string;
  templateId: string;
  name: string;
  operation: ChargeOperation;
  value: number;
}

export interface ProductCategory {
  id: string;
  name: string;     // e.g. "Tyres"
  series: string[]; // e.g. ["L-Series", "M-Series", "G-Series"]
}

export interface MasterItem {
  id: string;
  itemCode: string;
  categoryName: string;
  seriesName: string;
  rate: number;
  customFields: Record<string, string>;
}

export interface ManufacturerCatalog {
  id: string;
  name: string;
  categories: ProductCategory[];
  customColumns: CustomColumnDef[];
  items: MasterItem[];
}

export interface LineItem {
  uid: string;
  itemCode: string;
  categoryName: string;
  seriesName: string;
  rate: number;
  quantity: number;
  customFields: Record<string, string>;
}

export type BillStatus = 'open' | 'closed';

export interface OrderRecord {
  id: string;
  primaryMfgId: string;
  title: string;
  date: string;
  status: BillStatus;
  items: LineItem[];
  appliedCharges: AppliedStaticCharge[];
}

export const INITIAL_CHARGE_TEMPLATES: StaticChargeTemplate[] = [
  { id: 'chg-1', name: 'GST (18%)', operation: 'PERCENT_ADD', defaultValue: 18 },
  { id: 'chg-2', name: 'GST (12%)', operation: 'PERCENT_ADD', defaultValue: 12 },
  { id: 'chg-3', name: 'Delivery Fee', operation: 'FLAT_ADD', defaultValue: 250 },
  { id: 'chg-4', name: 'Discount (%)', operation: 'PERCENT_SUB', defaultValue: 5 },
];

export const INITIAL_CATALOGS: ManufacturerCatalog[] = [
  {
    id: 'mfg-1',
    name: 'Bharat Group',
    categories: [
      {
        id: 'cat-1',
        name: 'General',
        series: ['L-Series', 'M-Series', 'G-Series'],
      },
    ],
    customColumns: [
      { name: 'Description', defaultValue: 'Standard', dataType: 'alphanumeric' },
    ],
    items: [
      { id: '1', itemCode: 'L-342', categoryName: 'General', seriesName: 'L-Series', rate: 100, customFields: { Description: 'Standard' } },
      { id: '2', itemCode: 'L-561', categoryName: 'General', seriesName: 'L-Series', rate: 5, customFields: { Description: 'Standard' } },
      { id: '3', itemCode: 'L-780', categoryName: 'General', seriesName: 'L-Series', rate: 1344, customFields: { Description: 'Standard' } },
      { id: '4', itemCode: 'M-342', categoryName: 'General', seriesName: 'M-Series', rate: 11, customFields: { Description: 'Standard' } },
      { id: '5', itemCode: 'M-561', categoryName: 'General', seriesName: 'M-Series', rate: 31, customFields: { Description: 'Standard' } },
      { id: '6', itemCode: 'G-999', categoryName: 'General', seriesName: 'G-Series', rate: 100, customFields: { Description: 'Standard' } },
      { id: '7', itemCode: 'G-2094', categoryName: 'General', seriesName: 'G-Series', rate: 343, customFields: { Description: 'Standard' } },
    ],
  },
];