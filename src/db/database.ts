import * as SQLite from 'expo-sqlite';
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

const db = SQLite.openDatabaseSync('catalog_workspace.db');

export const getTodayISO = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const initDatabase = () => {
  db.execSync(`
    CREATE TABLE IF NOT EXISTS catalogs (
      id TEXT PRIMARY KEY NOT NULL,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS order_records (
      id TEXT PRIMARY KEY NOT NULL,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);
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
    // Auto-migrate older flat groups into a default Product Category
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

export const loadPersistedState = (): {
  catalogs: ManufacturerCatalog[];
  orderRecords: OrderRecord[];
  chargeTemplates: StaticChargeTemplate[];
  uiSettings: UISettings;
} => {
  initDatabase();

  // 1. Load Manufacturer Catalogs
  const catalogRows = db.getAllSync<{ id: string; data: string }>('SELECT * FROM catalogs');
  let catalogs: ManufacturerCatalog[] = [];

  if (catalogRows.length === 0) {
    catalogs = INITIAL_CATALOGS;
    for (const mfg of INITIAL_CATALOGS) {
      db.runSync('INSERT OR REPLACE INTO catalogs (id, data) VALUES (?, ?)', [
        mfg.id,
        JSON.stringify(mfg),
      ]);
    }
  } else {
    catalogs = catalogRows.map((row) => normalizeCatalog(JSON.parse(row.data)));
  }

  // 2. Load Dated Order Records
  const recordRows = db.getAllSync<{ id: string; data: string }>('SELECT * FROM order_records');
  let orderRecords: OrderRecord[] = [];

  if (recordRows.length === 0 && catalogs.length > 0) {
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
    db.runSync('INSERT OR REPLACE INTO order_records (id, data) VALUES (?, ?)', [
      initialRecord.id,
      JSON.stringify(initialRecord),
    ]);
  } else {
    orderRecords = recordRows.map((row) => {
      const parsed = JSON.parse(row.data);
      return {
        ...parsed,
        status: parsed.status === 'closed' ? 'closed' : 'open',
        items: Array.isArray(parsed.items)
          ? parsed.items.map((item: any) => ({
              ...item,
              categoryName: item.categoryName || 'General',
              seriesName: item.seriesName || item.groupName || 'Standard',
            }))
          : [],
      };
    });
  }

  // 3. Load Static Charge Presets
  const chargeMeta = db.getFirstSync<{ value: string }>(
    'SELECT value FROM app_meta WHERE key = ?',
    ['chargeTemplates']
  );
  const chargeTemplates: StaticChargeTemplate[] = chargeMeta
    ? JSON.parse(chargeMeta.value)
    : INITIAL_CHARGE_TEMPLATES;

  // 4. Load UI Theme & Size Settings
  const uiMeta = db.getFirstSync<{ value: string }>(
    'SELECT value FROM app_meta WHERE key = ?',
    ['uiSettings']
  );
  let uiSettings: UISettings = DEFAULT_UI_SETTINGS;
  if (uiMeta) {
    const parsed = JSON.parse(uiMeta.value);
    const migratedPercent =
      typeof parsed.uiScalePercent === 'number'
        ? parsed.uiScalePercent
        : parsed.scale === 'compact'
        ? 90
        : parsed.scale === 'large'
        ? 125
        : DEFAULT_UI_SETTINGS.uiScalePercent;
    const migratedKeypadPercent =
      typeof parsed.keypadScalePercent === 'number'
        ? parsed.keypadScalePercent
        : DEFAULT_UI_SETTINGS.keypadScalePercent;

    uiSettings = {
      ...DEFAULT_UI_SETTINGS,
      ...parsed,
      uiScalePercent: Math.min(350, Math.max(50, migratedPercent)),
      keypadScalePercent: Math.min(250, Math.max(50, migratedKeypadPercent)),
    };
  }

  return { catalogs, orderRecords, chargeTemplates, uiSettings };
};

export const saveCatalogsToDB = (catalogs: ManufacturerCatalog[]) => {
  db.execSync('DELETE FROM catalogs');
  for (const mfg of catalogs) {
    db.runSync('INSERT OR REPLACE INTO catalogs (id, data) VALUES (?, ?)', [
      mfg.id,
      JSON.stringify(mfg),
    ]);
  }
};

export const saveOrderRecordsToDB = (records: OrderRecord[]) => {
  db.execSync('DELETE FROM order_records');
  for (const rec of records) {
    db.runSync('INSERT OR REPLACE INTO order_records (id, data) VALUES (?, ?)', [
      rec.id,
      JSON.stringify(rec),
    ]);
  }
};

export const saveChargeTemplatesToDB = (templates: StaticChargeTemplate[]) => {
  db.runSync('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', [
    'chargeTemplates',
    JSON.stringify(templates),
  ]);
};

export const saveUISettingsToDB = (settings: UISettings) => {
  db.runSync('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', [
    'uiSettings',
    JSON.stringify(settings),
  ]);
};