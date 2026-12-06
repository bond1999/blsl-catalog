import {
  INITIAL_CATALOGS,
  INITIAL_CHARGE_TEMPLATES,
  DEFAULT_UI_SETTINGS,
  ManufacturerCatalog,
  OrderRecord,
  StaticChargeTemplate,
  CustomColumnDef,
  ColumnDataType,
  UISettings,
  ProductCategory,
} from '../types/catalog';

const STORAGE_KEYS = {
  catalogs: 'bsls_catalogs_v1',
  orderRecords: 'bsls_order_records_v1',
  chargeTemplates: 'bsls_charge_templates_v1',
  uiSettings: 'bsls_ui_settings_v1',
};

export const getTodayISO = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const initDatabase = () => {
  // No-op on web; localStorage is ready immediately
};

const VALID_DATA_TYPES: ColumnDataType[] = ['alphanumeric', 'numeric', 'text'];

const normalizeColumns = (cols: any[]): CustomColumnDef[] => {
  if (!Array.isArray(cols)) return [];
  return cols.map((c) => {
    if (typeof c === 'string') {
      return { name: c, defaultValue: '', dataType: 'alphanumeric' };
    }
    const dt: ColumnDataType = VALID_DATA_TYPES.includes(c.dataType)
      ? c.dataType
      : 'alphanumeric';
    return {
      name: c.name,
      defaultValue: c.defaultValue || '',
      dataType: dt,
    };
  });
};

const normalizeCatalog = (parsed: any): ManufacturerCatalog => {
  let categories: ProductCategory[] = [];

  if (Array.isArray(parsed.categories) && parsed.categories.length > 0) {
    categories = parsed.categories.map((cat: any, idx: number) => ({
      id: cat.id || `cat-${idx}-${Date.now()}`,
      name: cat.name || 'General',
      series:
        Array.isArray(cat.series) && cat.series.length > 0
          ? cat.series
          : ['Standard'],
    }));
  } else {
    const legacySeries: string[] =
      Array.isArray(parsed.groups) && parsed.groups.length > 0
        ? parsed.groups
        : ['Standard'];
    categories = [
      {
        id: `cat-migrated-${parsed.id || Date.now()}`,
        name: 'General',
        series: legacySeries,
      },
    ];
  }

  const defaultCatName = categories[0]?.name || 'General';
  const defaultSeriesName = categories[0]?.series[0] || 'Standard';

  const items = Array.isArray(parsed.items)
    ? parsed.items.map((item: any) => ({
        id: item.id,
        itemCode: item.itemCode || 'NEW-ID',
        categoryName: item.categoryName || defaultCatName,
        seriesName: item.seriesName || item.groupName || defaultSeriesName,
        rate: Number(item.rate) || 0,
        customFields: item.customFields || {},
      }))
    : [];

  return {
    id: parsed.id,
    name: parsed.name || 'Manufacturer',
    categories,
    customColumns: normalizeColumns(parsed.customColumns),
    items,
  };
};

const readJSON = <T,>(key: string): T | null => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const writeJSON = (key: string, value: unknown) => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`Failed to save ${key} to localStorage:`, err);
  }
};

export const loadPersistedState = (): {
  catalogs: ManufacturerCatalog[];
  orderRecords: OrderRecord[];
  chargeTemplates: StaticChargeTemplate[];
  uiSettings: UISettings;
} => {
  // 1. Load Manufacturer Catalogs
  const storedCatalogs = readJSON<any[]>(STORAGE_KEYS.catalogs);
  let catalogs: ManufacturerCatalog[] = [];

  if (!storedCatalogs || storedCatalogs.length === 0) {
    catalogs = INITIAL_CATALOGS;
    writeJSON(STORAGE_KEYS.catalogs, catalogs);
  } else {
    catalogs = storedCatalogs.map(normalizeCatalog);
  }

  // 2. Load Dated Order Records
  const storedRecords = readJSON<any[]>(STORAGE_KEYS.orderRecords);
  let orderRecords: OrderRecord[] = [];

  if (!storedRecords || storedRecords.length === 0) {
    if (catalogs.length > 0) {
      const firstMfg = catalogs[0];
      const initialRecord: OrderRecord = {
        id: `rec-${Date.now()}`,
        primaryMfgId: firstMfg.id,
        title: 'Bill of Supply',
        date: getTodayISO(),
        status: 'open',
        items: [
          {
            uid: 'init-1',
            itemCode: 'L-561',
            categoryName: 'General',
            seriesName: 'L-Series',
            rate: 5,
            quantity: 138,
            customFields: { Description: 'Standard' },
          },
        ],
        appliedCharges: [
          {
            uid: 'chg-init-1',
            templateId: 'chg-1',
            name: 'GST (18%)',
            operation: 'PERCENT_ADD',
            value: 18,
          },
        ],
      };
      orderRecords = [initialRecord];
      writeJSON(STORAGE_KEYS.orderRecords, orderRecords);
    }
  } else {
    orderRecords = storedRecords.map((parsed: any) => ({
      ...parsed,
      status: parsed.status === 'closed' ? 'closed' : 'open',
      items: Array.isArray(parsed.items)
        ? parsed.items.map((item: any) => ({
            ...item,
            categoryName: item.categoryName || 'General',
            seriesName: item.seriesName || item.groupName || 'Standard',
          }))
        : [],
    }));
  }

  // 3. Load Static Charge Presets
  const storedCharges = readJSON<StaticChargeTemplate[]>(STORAGE_KEYS.chargeTemplates);
  const chargeTemplates = storedCharges || INITIAL_CHARGE_TEMPLATES;

  // 4. Load UI Settings (default built-in keypad OFF on PC so physical keyboard works immediately)
  const storedUI = readJSON<Partial<UISettings>>(STORAGE_KEYS.uiSettings);
  const uiSettings: UISettings = {
    ...DEFAULT_UI_SETTINGS,
    useCustomKeypad: false,
    ...(storedUI || {}),
    uiScalePercent: Math.min(
      350,
      Math.max(50, storedUI?.uiScalePercent ?? DEFAULT_UI_SETTINGS.uiScalePercent)
    ),
    keypadScalePercent: Math.min(
      250,
      Math.max(50, storedUI?.keypadScalePercent ?? DEFAULT_UI_SETTINGS.keypadScalePercent)
    ),
  };

  return { catalogs, orderRecords, chargeTemplates, uiSettings };
};

export const saveCatalogsToDB = (catalogs: ManufacturerCatalog[]) => {
  writeJSON(STORAGE_KEYS.catalogs, catalogs);
};

export const saveOrderRecordsToDB = (records: OrderRecord[]) => {
  writeJSON(STORAGE_KEYS.orderRecords, records);
};

export const saveChargeTemplatesToDB = (templates: StaticChargeTemplate[]) => {
  writeJSON(STORAGE_KEYS.chargeTemplates, templates);
};

export const saveUISettingsToDB = (settings: UISettings) => {
  writeJSON(STORAGE_KEYS.uiSettings, settings);
};