import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  useWindowDimensions,
  Platform,
  Alert,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  INITIAL_CATALOGS,
  INITIAL_CHARGE_TEMPLATES,
  DEFAULT_UI_SETTINGS,
  ManufacturerCatalog,
  ProductCategory,
  MasterItem,
  LineItem,
  CustomColumnDef,
  ColumnDataType,
  StaticChargeTemplate,
  AppliedStaticCharge,
  ChargeOperation,
  OrderRecord,
  BillStatus,
  UISettings,
  ThemeId,
} from '../types/catalog';
import { THEMES, getScaleMetrics } from '../types/theme';
import {
  getTodayISO,
  loadPersistedState,
  saveCatalogsToDB,
  saveOrderRecordsToDB,
  saveChargeTemplatesToDB,
  saveUISettingsToDB,
} from '../db/database';
import ScaleSlider from '../components/ScaleSlider';
import NumericKeypad, { KeypadKey } from '../components/NumericKeypad';

type SortConfig = { column: string; direction: 'asc' | 'desc' } | null;
type ViewMode = 'CALENDAR_OVERVIEW' | 'WORKSPACE' | 'MASTER_EDITOR';

type KeypadTarget =
  | { kind: 'order_rate'; uid: string; draftKey: string; label: string }
  | { kind: 'order_qty'; uid: string; draftKey: string; label: string }
  | { kind: 'order_custom'; uid: string; col: CustomColumnDef; label: string }
  | { kind: 'charge_val'; uid: string; draftKey: string; label: string }
  | { kind: 'master_rate'; itemId: string; draftKey: string; label: string }
  | { kind: 'master_custom'; itemId: string; col: CustomColumnDef; label: string }
  | { kind: 'template_val'; templateId: string; draftKey: string; label: string }
  | null;

const CHARGE_OPS: ChargeOperation[] = [
  'PERCENT_ADD',
  'PERCENT_SUB',
  'FLAT_ADD',
  'FLAT_SUB',
  'MULTIPLY',
];

const OPERATION_LABELS: Record<ChargeOperation, string> = {
  PERCENT_ADD: '+%',
  PERCENT_SUB: '-%',
  FLAT_ADD: '+Rs.',
  FLAT_SUB: '-Rs.',
  MULTIPLY: 'x Sub',
};

const OPERATION_SHORT: Record<ChargeOperation, string> = {
  PERCENT_ADD: '+%',
  PERCENT_SUB: '-%',
  FLAT_ADD: '+Rs.',
  FLAT_SUB: '-Rs.',
  MULTIPLY: 'x',
};

const DATA_TYPES: ColumnDataType[] = ['alphanumeric', 'numeric', 'text'];

const DATA_TYPE_SHORT: Record<ColumnDataType, string> = {
  alphanumeric: 'A-Z/0-9',
  numeric: '0-9 Only',
  text: 'Any',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const formatNum = (val: number) =>
  Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const sanitizeNumericInput = (val: string) => {
  const stripped = val.replace(/[^0-9.]/g, '');
  const parts = stripped.split('.');
  if (parts.length <= 2) return stripped;
  return `${parts[0]}.${parts.slice(1).join('')}`;
};

const sanitizeByDataType = (val: string, dataType: ColumnDataType): string => {
  if (dataType === 'numeric') return sanitizeNumericInput(val);
  if (dataType === 'alphanumeric') return val.replace(/[^a-zA-Z0-9 ]/g, '');
  return val;
};

const cycleSort = (current: SortConfig, column: string): SortConfig => {
  if (!current || current.column !== column) return { column, direction: 'asc' };
  if (current.direction === 'asc') return { column, direction: 'desc' };
  return null;
};

const getSortArrow = (current: SortConfig, column: string): string => {
  if (!current || current.column !== column) return ' ⇅';
  return current.direction === 'asc' ? ' ▲' : ' ▼';
};

export default function WorkspaceScreen({ onGoHome }: { onGoHome?: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isLandscape = width > height || width >= 700;

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [isSummaryCollapsed, setIsSummaryCollapsed] = useState(false);

  // Minimize toggles for Extra Charges panels
  const [isSidebarChargesMinimized, setIsSidebarChargesMinimized] = useState(false);
  const [isEditorChargesMinimized, setIsEditorChargesMinimized] = useState(false);

  // Persisted Data
  const [catalogs, setCatalogs] = useState<ManufacturerCatalog[]>(INITIAL_CATALOGS);
  const [chargeTemplates, setChargeTemplates] = useState<StaticChargeTemplate[]>(
    INITIAL_CHARGE_TEMPLATES
  );
  const [orderRecords, setOrderRecords] = useState<OrderRecord[]>([]);
  const [uiSettings, setUiSettings] = useState<UISettings>(DEFAULT_UI_SETTINGS);

  // Active Theme & Continuous Scale Metrics
  const theme = THEMES[uiSettings.themeId] || THEMES.sage;
  const sc = useMemo(
    () => getScaleMetrics(uiSettings.uiScalePercent),
    [uiSettings.uiScalePercent]
  );
  const cw = (base: number) => Math.round(base * sc.colMult);

  // Active Navigation State — Defaults to Calendar Overview
  const [activeMfgId, setActiveMfgId] = useState<string>(INITIAL_CATALOGS[0].id);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayISO());
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('CALENDAR_OVERVIEW');
  const [overviewStatusFilter, setOverviewStatusFilter] = useState<'ALL' | BillStatus>('ALL');

  // Hierarchy Filters (Category -> Series)
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedSeries, setSelectedSeries] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Auto-focus Qty refs for newly added order items
  const orderListRef = useRef<any>(null);
  const qtyInputRefs = useRef<Record<string, any>>({});
  const [pendingFocusQtyUid, setPendingFocusQtyUid] = useState<string | null>(null);

  // Custom Keypad State
  const [isKeypadVisible, setIsKeypadVisible] = useState(false);
  const [keypadTarget, setKeypadTarget] = useState<KeypadTarget>(null);
  const [keypadFreshFocus, setKeypadFreshFocus] = useState(false);

  // Draft numeric strings for smooth decimal editing
  const [numDrafts, setNumDrafts] = useState<Record<string, string>>({});

  // Column Sorting
  const [orderSort, setOrderSort] = useState<SortConfig>(null);
  const [masterSort, setMasterSort] = useState<SortConfig>(null);

  // Modals
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [calendarMonthOffset, setCalendarMonthOffset] = useState(0);
  const [calendarActionMode, setCalendarActionMode] = useState<'VIEW_DATE' | 'MOVE_BILL' | 'DUPLICATE_BILL'>(
    'VIEW_DATE'
  );
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [exportMfgIds, setExportMfgIds] = useState<string[]>([]);
  const [exportDateMode, setExportDateMode] = useState<'ALL' | 'RANGE'>('ALL');
  const [exportFromDate, setExportFromDate] = useState<string>(getTodayISO());
  const [exportToDate, setExportToDate] = useState<string>(getTodayISO());
  const [exportSkippedDates, setExportSkippedDates] = useState<string[]>([]);

  // 5-Second Delete Manufacturer Confirmation Modal
  const [isDeleteMfgOpen, setIsDeleteMfgOpen] = useState(false);
  const [deleteMfgCountdown, setDeleteMfgCountdown] = useState(5);

  // Master Item Category/Series Picker Modal
  const [assignPickerItemId, setAssignPickerItemId] = useState<string | null>(null);

  const [renameTarget, setRenameTarget] = useState<
    | { kind: 'mfg'; currentName: string }
    | { kind: 'category'; currentName: string }
    | { kind: 'series'; catName: string; currentName: string }
    | { kind: 'clone_mfg'; currentName: string }
    | null
  >(null);
  const [renameInputVal, setRenameInputVal] = useState('');

  const handleConfirmRenameOrClone = () => {
    const trimmed = renameInputVal.trim();
    if (!trimmed || !renameTarget) return;

    if (renameTarget.kind === 'mfg') {
      setCatalogs((prev) =>
        prev.map((m) => (m.id === activeMfg.id ? { ...m, name: trimmed } : m))
      );
    } else if (renameTarget.kind === 'category') {
      const oldName = renameTarget.currentName;
      setCatalogs((prev) =>
        prev.map((m) =>
          m.id === activeMfg.id
            ? {
                ...m,
                categories: m.categories.map((c) =>
                  c.name === oldName ? { ...c, name: trimmed } : c
                ),
                items: m.items.map((it) =>
                  it.categoryName === oldName ? { ...it, categoryName: trimmed } : it
                ),
              }
            : m
        )
      );
      if (selectedCategory === oldName) setSelectedCategory(trimmed);
    } else if (renameTarget.kind === 'series') {
      const { catName, currentName: oldSer } = renameTarget;
      setCatalogs((prev) =>
        prev.map((m) =>
          m.id === activeMfg.id
            ? {
                ...m,
                categories: m.categories.map((c) =>
                  c.name === catName
                    ? { ...c, series: c.series.map((s) => (s === oldSer ? trimmed : s)) }
                    : c
                ),
                items: m.items.map((it) =>
                  it.categoryName === catName && it.seriesName === oldSer
                    ? { ...it, seriesName: trimmed }
                    : it
                ),
              }
            : m
        )
      );
      if (selectedSeries === oldSer) setSelectedSeries(trimmed);
    } else if (renameTarget.kind === 'clone_mfg') {
      const now = Date.now();
      const clonedMfg: ManufacturerCatalog = {
        id: `mfg-${now}`,
        name: trimmed,
        categories: activeMfg.categories.map((c, idx) => ({
          id: `cat-${now}-${idx}`,
          name: c.name,
          series: [...c.series],
        })),
        customColumns: activeMfg.customColumns.map((col) => ({ ...col })),
        items: activeMfg.items.map((it, idx) => ({
          ...it,
          id: `item-${now}-${idx}`,
          customFields: { ...it.customFields },
        })),
      };
      setCatalogs((prev) => [...prev, clonedMfg]);
      handleSelectManufacturer(clonedMfg.id);
    }

    setRenameTarget(null);
    setRenameInputVal('');
  };

  // Master Editor Inputs
  const [newMfgName, setNewMfgName] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newSeriesName, setNewSeriesName] = useState('');
  const [newMasterColName, setNewMasterColName] = useState('');
  const [newMasterColDefault, setNewMasterColDefault] = useState('');
  const [newMasterColType, setNewMasterColType] = useState<ColumnDataType>('alphanumeric');
  const [newChargeName, setNewChargeName] = useState('');
  const [newChargeVal, setNewChargeVal] = useState('');
  const [newChargeOp, setNewChargeOp] = useState<ChargeOperation>('PERCENT_ADD');

  useEffect(() => {
    if (Platform.OS === 'android') {
      NavigationBar.setVisibilityAsync(isFullscreen ? 'hidden' : 'visible');
    }
  }, [isFullscreen]);

  // 5-second countdown effect for Delete Manufacturer modal
  useEffect(() => {
    if (!isDeleteMfgOpen) return;
    if (deleteMfgCountdown <= 0) return;
    const timer = setTimeout(() => {
      setDeleteMfgCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [isDeleteMfgOpen, deleteMfgCountdown]);

  // Auto-focus System Keyboard Qty input when a product is added (when custom keypad is OFF)
  useEffect(() => {
    if (!pendingFocusQtyUid) return;
    const timer = setTimeout(() => {
      orderListRef.current?.scrollToEnd?.({ animated: true });
      if (!uiSettings.useCustomKeypad) {
        qtyInputRefs.current[pendingFocusQtyUid]?.focus?.();
      }
      setPendingFocusQtyUid(null);
    }, 90);
    return () => clearTimeout(timer);
  }, [pendingFocusQtyUid, uiSettings.useCustomKeypad]);

  const sortedCatalogs = useMemo(
    () =>
      [...catalogs].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      ),
    [catalogs]
  );

  // Load Persisted State
  useEffect(() => {
    const persisted = loadPersistedState();
    if (persisted.catalogs.length > 0) {
      const sorted = [...persisted.catalogs].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      );
      setCatalogs(persisted.catalogs);
      setActiveMfgId(sorted[0].id);
    }
    setChargeTemplates(persisted.chargeTemplates);
    setOrderRecords(persisted.orderRecords);
    setUiSettings(persisted.uiSettings);
    setIsLoaded(true);
  }, []);

  // Auto-Save Hooks (Automatically persists every open or closed bill state)
  useEffect(() => {
    if (isLoaded) saveCatalogsToDB(catalogs);
  }, [catalogs, isLoaded]);

  useEffect(() => {
    if (isLoaded) saveOrderRecordsToDB(orderRecords);
  }, [orderRecords, isLoaded]);

  useEffect(() => {
    if (isLoaded) saveChargeTemplatesToDB(chargeTemplates);
  }, [chargeTemplates, isLoaded]);

  useEffect(() => {
    if (isLoaded) saveUISettingsToDB(uiSettings);
  }, [uiSettings, isLoaded]);

  const activeMfg = useMemo(
    () => sortedCatalogs.find((c) => c.id === activeMfgId) || sortedCatalogs[0],
    [sortedCatalogs, activeMfgId]
  );

  const activeCategoryObj = useMemo(
    () =>
      selectedCategory === 'ALL'
        ? null
        : activeMfg.categories.find((c) => c.name === selectedCategory) || null,
    [activeMfg.categories, selectedCategory]
  );

  const availableSeriesForFilter = useMemo(() => {
    if (activeCategoryObj) return activeCategoryObj.series;
    return [];
  }, [activeCategoryObj]);

  const dayRecords = useMemo(
    () =>
      orderRecords.filter(
        (r) => r.primaryMfgId === activeMfg.id && r.date === selectedDate
      ),
    [orderRecords, activeMfg.id, selectedDate]
  );

  const activeRecord = useMemo(() => {
    if (dayRecords.length === 0) return null;
    return dayRecords.find((r) => r.id === activeRecordId) || dayRecords[0];
  }, [dayRecords, activeRecordId]);

  const confirmAction = (title: string, message: string, onConfirm: () => void) => {
    if (!uiSettings.confirmDeletes) {
      onConfirm();
      return;
    }
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) {
        onConfirm();
      }
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onConfirm },
    ]);
  };

  // Numeric Draft Helpers
  const handleNumericDraftChange = (
    draftKey: string,
    rawText: string,
    onValidNumber: (num: number) => void
  ) => {
    const clean = sanitizeNumericInput(rawText);
    setNumDrafts((prev) => ({ ...prev, [draftKey]: clean }));
    const parsed = parseFloat(clean);
    onValidNumber(isNaN(parsed) ? 0 : parsed);
  };

  const clearNumericDraft = (draftKey: string) => {
    setNumDrafts((prev) => {
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
  };

  // Calculations (All Static Charges strictly on Subtotal)
  const calculateRecordSummary = (rec: OrderRecord | null) => {
    if (!rec) {
      return {
        totalQty: 0,
        subtotal: 0,
        chargeBreakdown: [] as { charge: AppliedStaticCharge; computedAmount: number }[],
        grandTotal: 0,
      };
    }

    const totalQty = rec.items.reduce((acc, r) => acc + (Number(r.quantity) || 0), 0);
    const subtotal = rec.items.reduce(
      (acc, r) => acc + (Number(r.rate) || 0) * (Number(r.quantity) || 0),
      0
    );

    // Pre-sum flat charges so GST/% charges can include them when enabled in Settings
    const flatChargesNet = rec.appliedCharges.reduce((acc, chg) => {
      const val = Number(chg.value) || 0;
      if (chg.operation === 'FLAT_ADD') return acc + val;
      if (chg.operation === 'FLAT_SUB') return acc - val;
      return acc;
    }, 0);

    const percentBase = uiSettings.gstOnAdditionalCharges
      ? subtotal + flatChargesNet
      : subtotal;

    let totalChargesDelta = 0;
    const chargeBreakdown = rec.appliedCharges.map((charge) => {
      const val = Number(charge.value) || 0;
      let delta = 0;
      if (charge.operation === 'PERCENT_ADD') delta = (percentBase * val) / 100;
      else if (charge.operation === 'PERCENT_SUB') delta = -((percentBase * val) / 100);
      else if (charge.operation === 'FLAT_ADD') delta = val;
      else if (charge.operation === 'FLAT_SUB') delta = -val;
      else if (charge.operation === 'MULTIPLY') delta = percentBase * val - percentBase;

      totalChargesDelta += delta;
      return { charge, computedAmount: delta };
    });

    return {
      totalQty,
      subtotal,
      chargeBreakdown,
      grandTotal: subtotal + totalChargesDelta,
    };
  };

  const { totalQty, subtotal, chargeBreakdown, grandTotal } = useMemo(
    () => calculateRecordSummary(activeRecord),
    [activeRecord, uiSettings.gstOnAdditionalCharges]
  );

  // --- SELECTION & NAVIGATION HELPERS ---

  const setRecordStatus = (recordId: string, status: BillStatus) => {
    setOrderRecords((prev) =>
      prev.map((r) => (r.id === recordId ? { ...r, status } : r))
    );
  };

  // Clicking any manufacturer opens its Calendar Overview (stays in Master Editor if editing catalog)
  // Any open bill being left is automatically kept saved as 'open' (unconfirmed)
  const handleSelectManufacturer = (mfgId: string) => {
    setActiveMfgId(mfgId);
    setSelectedCategory('ALL');
    setSelectedSeries('ALL');
    setSearchQuery('');
    setActiveRecordId(null);
    setOrderSort(null);
    setMasterSort(null);
    setKeypadTarget(null);
    setIsKeypadVisible(false);
    if (viewMode !== 'MASTER_EDITOR') {
      setViewMode('CALENDAR_OVERVIEW');
    }
  };

  // Opening a specific date or bill from the Calendar Overview
  const handleOpenDateFromCalendar = (isoDate: string, recordId?: string) => {
    setSelectedDate(isoDate);
    setActiveRecordId(recordId || null);
    setKeypadTarget(null);
    setViewMode('WORKSPACE');
  };

  // Leaving a bill via "← Calendar" / "Done": asks to Save & Confirm if currently Open
  const handleReturnToCalendar = () => {
    setKeypadTarget(null);
    setIsKeypadVisible(false);

    if (
      activeRecord &&
      activeRecord.status === 'open' &&
      (activeRecord.items.length > 0 || activeRecord.appliedCharges.length > 0)
    ) {
      if (Platform.OS === 'web') {
        const shouldConfirm =
          typeof window !== 'undefined' &&
          window.confirm(
            `"${activeRecord.title}" (${activeRecord.date}) is still open.\n\nClick OK to Save & Confirm (Close), or Cancel to leave it auto-saved as Open.`
          );
        if (shouldConfirm) {
          setRecordStatus(activeRecord.id, 'closed');
        }
        setViewMode('CALENDAR_OVERVIEW');
        return;
      }

      Alert.alert(
        'Save & Confirm Bill?',
        `"${activeRecord.title}" (${activeRecord.date}) is still open.\n\nConfirm & close this bill, or leave it auto-saved as an open draft?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Leave as Open',
            onPress: () => setViewMode('CALENDAR_OVERVIEW'),
          },
          {
            text: '✓ Save & Confirm',
            onPress: () => {
              setRecordStatus(activeRecord.id, 'closed');
              setViewMode('CALENDAR_OVERVIEW');
            },
          },
        ]
      );
      return;
    }

    setViewMode('CALENDAR_OVERVIEW');
  };

  const handleSelectCategory = (catName: string) => {
    setSelectedCategory(catName);
    setSelectedSeries('ALL');
    setSearchQuery('');
  };

  const handleSelectSeries = (seriesName: string) => {
    setSelectedSeries(seriesName);
    setSearchQuery('');
  };

  // --- MASTER CATALOG MUTATIONS ---

  const handleAddManufacturer = () => {
    const trimmed = newMfgName.trim();
    if (!trimmed) return;
    const newMfg: ManufacturerCatalog = {
      id: `mfg-${Date.now()}`,
      name: trimmed,
      categories: [
        {
          id: `cat-${Date.now()}`,
          name: 'General',
          series: ['Standard'],
        },
      ],
      customColumns: [],
      items: [],
    };
    setCatalogs((prev) => [...prev, newMfg]);
    handleSelectManufacturer(newMfg.id);
    setNewMfgName('');
  };

  const handleRequestDeleteManufacturer = () => {
    if (catalogs.length <= 1) {
      Alert.alert('Cannot Delete', 'At least one manufacturer must remain in the catalog.');
      return;
    }
    setDeleteMfgCountdown(5);
    setIsDeleteMfgOpen(true);
  };

  const handleConfirmDeleteManufacturer = () => {
    if (deleteMfgCountdown > 0) return;
    const mfgIdToDelete = activeMfg.id;
    const remaining = sortedCatalogs.filter((c) => c.id !== mfgIdToDelete);
    if (remaining.length === 0) return;

    setCatalogs((prev) => prev.filter((c) => c.id !== mfgIdToDelete));
    setOrderRecords((prev) => prev.filter((r) => r.primaryMfgId !== mfgIdToDelete));
    setIsDeleteMfgOpen(false);
    handleSelectManufacturer(remaining[0].id);
  };

  const handleAddCategory = () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (activeMfg.categories.some((c) => c.name.toLowerCase() === trimmed.toLowerCase())) {
      Alert.alert('Duplicate Category', `"${trimmed}" already exists.`);
      return;
    }
    const newCat: ProductCategory = {
      id: `cat-${Date.now()}`,
      name: trimmed,
      series: ['Standard'],
    };
    setCatalogs((prev) =>
      prev.map((mfg) =>
        mfg.id === activeMfg.id
          ? { ...mfg, categories: [...mfg.categories, newCat] }
          : mfg
      )
    );
    setNewCategoryName('');
    handleSelectCategory(trimmed);
  };

  const handleRemoveCategory = (catToRemove: string) => {
    if (activeMfg.categories.length <= 1) return;
    confirmAction('Remove Product Category', `Remove "${catToRemove}" and its series list?`, () => {
      setCatalogs((prev) =>
        prev.map((mfg) =>
          mfg.id === activeMfg.id
            ? {
                ...mfg,
                categories: mfg.categories.filter((c) => c.name !== catToRemove),
              }
            : mfg
        )
      );
      if (selectedCategory === catToRemove) {
        handleSelectCategory('ALL');
      }
    });
  };

  const handleAddSeries = () => {
    const trimmed = newSeriesName.trim();
    if (!trimmed) return;
    const targetCatName =
      selectedCategory !== 'ALL' ? selectedCategory : activeMfg.categories[0]?.name;
    if (!targetCatName) return;

    const targetCat = activeMfg.categories.find((c) => c.name === targetCatName);
    if (targetCat?.series.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      Alert.alert('Duplicate Series', `"${trimmed}" already exists under ${targetCatName}.`);
      return;
    }

    setCatalogs((prev) =>
      prev.map((mfg) => {
        if (mfg.id !== activeMfg.id) return mfg;
        return {
          ...mfg,
          categories: mfg.categories.map((cat) =>
            cat.name === targetCatName ? { ...cat, series: [...cat.series, trimmed] } : cat
          ),
        };
      })
    );
    setNewSeriesName('');
    setSelectedCategory(targetCatName);
    handleSelectSeries(trimmed);
  };

  const handleRemoveSeries = (catName: string, seriesToRemove: string) => {
    const cat = activeMfg.categories.find((c) => c.name === catName);
    if (!cat || cat.series.length <= 1) return;
    confirmAction('Remove Series', `Remove "${seriesToRemove}" from ${catName}?`, () => {
      setCatalogs((prev) =>
        prev.map((mfg) => {
          if (mfg.id !== activeMfg.id) return mfg;
          return {
            ...mfg,
            categories: mfg.categories.map((c) =>
              c.name === catName
                ? { ...c, series: c.series.filter((s) => s !== seriesToRemove) }
                : c
            ),
          };
        })
      );
      if (selectedSeries === seriesToRemove) {
        setSelectedSeries('ALL');
      }
    });
  };

  const handleAddMasterColumn = () => {
    const trimmedName = newMasterColName.trim();
    const defaultVal = sanitizeByDataType(newMasterColDefault.trim(), newMasterColType);
    if (!trimmedName || activeMfg.customColumns.some((c) => c.name === trimmedName)) return;

    const newCol: CustomColumnDef = {
      name: trimmedName,
      defaultValue: defaultVal,
      dataType: newMasterColType,
    };

    setCatalogs((prev) =>
      prev.map((mfg) => {
        if (mfg.id !== activeMfg.id) return mfg;
        return {
          ...mfg,
          customColumns: [...mfg.customColumns, newCol],
          items: mfg.items.map((item) => ({
            ...item,
            customFields: {
              ...item.customFields,
              [trimmedName]: item.customFields[trimmedName] ?? defaultVal,
            },
          })),
        };
      })
    );
    setNewMasterColName('');
    setNewMasterColDefault('');
  };

  const updateMasterColumnDefault = (
    colName: string,
    newDefault: string,
    dataType: ColumnDataType
  ) => {
    const sanitized = sanitizeByDataType(newDefault, dataType);
    setCatalogs((prev) =>
      prev.map((mfg) =>
        mfg.id === activeMfg.id
          ? {
              ...mfg,
              customColumns: mfg.customColumns.map((c) =>
                c.name === colName ? { ...c, defaultValue: sanitized } : c
              ),
            }
          : mfg
      )
    );
  };

  const cycleMasterColumnDataType = (colName: string) => {
    setCatalogs((prev) =>
      prev.map((mfg) => {
        if (mfg.id !== activeMfg.id) return mfg;
        return {
          ...mfg,
          customColumns: mfg.customColumns.map((c) => {
            if (c.name !== colName) return c;
            const nextIdx = (DATA_TYPES.indexOf(c.dataType) + 1) % DATA_TYPES.length;
            return { ...c, dataType: DATA_TYPES[nextIdx] };
          }),
        };
      })
    );
  };

  const handleRemoveMasterColumn = (colName: string) => {
    confirmAction('Delete Column', `Delete column "${colName}" from ${activeMfg.name}?`, () => {
      setCatalogs((prev) =>
        prev.map((mfg) =>
          mfg.id === activeMfg.id
            ? {
                ...mfg,
                customColumns: mfg.customColumns.filter((c) => c.name !== colName),
              }
            : mfg
        )
      );
    });
  };

  const handleAddNewMasterItem = () => {
    const targetCat =
      activeCategoryObj || activeMfg.categories[0] || { name: 'General', series: ['Standard'] };
    const targetSeries =
      selectedSeries !== 'ALL' && targetCat.series.includes(selectedSeries)
        ? selectedSeries
        : targetCat.series[0] || 'Standard';

    const initialCustomFields: Record<string, string> = {};
    activeMfg.customColumns.forEach((col) => {
      initialCustomFields[col.name] = col.defaultValue;
    });

    const newItem: MasterItem = {
      id: `item-${Date.now()}`,
      itemCode: 'NEW-ID',
      categoryName: targetCat.name,
      seriesName: targetSeries,
      rate: 0,
      customFields: initialCustomFields,
    };
    setCatalogs((prev) =>
      prev.map((mfg) =>
        mfg.id === activeMfg.id ? { ...mfg, items: [newItem, ...mfg.items] } : mfg
      )
    );
  };

  const updateMasterItem = (
    itemId: string,
    field: 'itemCode' | 'categoryName' | 'seriesName' | 'rate',
    value: string | number
  ) => {
    setCatalogs((prev) =>
      prev.map((mfg) => {
        if (mfg.id !== activeMfg.id) return mfg;
        return {
          ...mfg,
          items: mfg.items.map((item) =>
            item.id === itemId ? { ...item, [field]: value } : item
          ),
        };
      })
    );
  };

  const assignMasterItemHierarchy = (
    itemId: string,
    categoryName: string,
    seriesName: string
  ) => {
    setCatalogs((prev) =>
      prev.map((mfg) => {
        if (mfg.id !== activeMfg.id) return mfg;
        return {
          ...mfg,
          items: mfg.items.map((item) =>
            item.id === itemId ? { ...item, categoryName, seriesName } : item
          ),
        };
      })
    );
    setAssignPickerItemId(null);
  };

  const updateMasterItemCustomField = (
    itemId: string,
    col: CustomColumnDef,
    value: string
  ) => {
    const sanitized = sanitizeByDataType(value, col.dataType);
    setCatalogs((prev) =>
      prev.map((mfg) => {
        if (mfg.id !== activeMfg.id) return mfg;
        return {
          ...mfg,
          items: mfg.items.map((item) =>
            item.id === itemId
              ? { ...item, customFields: { ...item.customFields, [col.name]: sanitized } }
              : item
          ),
        };
      })
    );
  };

  const deleteMasterItem = (itemId: string, code: string) => {
    confirmAction('Delete Product', `Remove "${code}" from Master Catalog?`, () => {
      setCatalogs((prev) =>
        prev.map((mfg) =>
          mfg.id === activeMfg.id
            ? { ...mfg, items: mfg.items.filter((i) => i.id !== itemId) }
            : mfg
        )
      );
    });
  };

  // --- STATIC CHARGE PRESETS ---

  const handleAddChargeTemplate = () => {
    const trimmed = newChargeName.trim();
    if (!trimmed) return;
    const parsedVal = parseFloat(sanitizeNumericInput(newChargeVal));
    const newTemp: StaticChargeTemplate = {
      id: `chg-${Date.now()}`,
      name: trimmed,
      operation: newChargeOp,
      defaultValue: isNaN(parsedVal) ? 0 : parsedVal,
    };
    setChargeTemplates((prev) => [...prev, newTemp]);
    setNewChargeName('');
    setNewChargeVal('');
  };

  const updateChargeTemplate = (
    id: string,
    field: 'name' | 'operation' | 'defaultValue',
    val: string | number
  ) => {
    setChargeTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, [field]: val } : t))
    );
  };

  const cycleChargeTemplateOp = (id: string) => {
    setChargeTemplates((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const nextIdx = (CHARGE_OPS.indexOf(t.operation) + 1) % CHARGE_OPS.length;
        return { ...t, operation: CHARGE_OPS[nextIdx] };
      })
    );
  };

  const deleteChargeTemplate = (id: string, name: string) => {
    confirmAction('Delete Charge Preset', `Remove "${name}" preset?`, () => {
      setChargeTemplates((prev) => prev.filter((t) => t.id !== id));
    });
  };

  // --- ACTIVE BILL MUTATIONS (Any edit marks the bill 'open' until confirmed) ---

  const createNewBillOnDate = (
    mfgId: string,
    dateISO: string,
    initialItems: LineItem[] = []
  ) => {
    const newRec: OrderRecord = {
      id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      primaryMfgId: mfgId,
      title: 'Bill of Supply',
      date: dateISO,
      status: 'open',
      items: initialItems,
      appliedCharges: [],
    };
    setOrderRecords((prev) => [newRec, ...prev]);
    setActiveRecordId(newRec.id);
    return newRec;
  };
  
  const duplicateActiveBillToDate = (targetDateISO: string) => {
    if (!activeRecord) return;
    const now = Date.now();
    const clonedRec: OrderRecord = {
      ...activeRecord,
      id: `rec-${now}-${Math.random().toString(36).slice(2, 5)}`,
      title: `${activeRecord.title} (Copy)`,
      date: targetDateISO,
      status: 'open',
      items: activeRecord.items.map((item, idx) => ({
        ...item,
        uid: `${item.itemCode}-${now}-${idx}`,
        customFields: { ...item.customFields },
      })),
      appliedCharges: activeRecord.appliedCharges.map((chg, idx) => ({
        ...chg,
        uid: `appchg-${now}-${idx}`,
      })),
    };
    setOrderRecords((prev) => [clonedRec, ...prev]);
    setSelectedDate(targetDateISO);
    setActiveRecordId(clonedRec.id);
  };

  const updateActiveRecordMeta = (field: 'title' | 'date', value: string) => {
    if (!activeRecord) return;
    setOrderRecords((prev) =>
      prev.map((r) =>
        r.id === activeRecord.id ? { ...r, [field]: value, status: 'open' } : r
      )
    );
  };

  const deleteActiveRecord = () => {
    if (!activeRecord) return;
    confirmAction(
      'Delete Bill',
      `Delete "${activeRecord.title}" (${activeRecord.date})?`,
      () => {
        setOrderRecords((prev) => prev.filter((r) => r.id !== activeRecord.id));
        setActiveRecordId(null);
      }
    );
  };

  const handleAddItemToOrder = (item: MasterItem) => {
    const mergedFields: Record<string, string> = {};
    activeMfg.customColumns.forEach((col) => {
      mergedFields[col.name] = item.customFields[col.name] ?? col.defaultValue;
    });

    const newLine: LineItem = {
      uid: `${item.itemCode}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      itemCode: item.itemCode,
      categoryName: item.categoryName,
      seriesName: item.seriesName,
      rate: item.rate,
      quantity: 1,
      customFields: mergedFields,
    };

    if (!activeRecord) {
      createNewBillOnDate(activeMfg.id, selectedDate, [newLine]);
    } else {
      setOrderRecords((prev) =>
        prev.map((r) =>
          r.id === activeRecord.id
            ? { ...r, status: 'open', items: [...r.items, newLine] }
            : r
        )
      );
    }

    const qtyDraftKey = `oqty-${newLine.uid}`;
    if (uiSettings.useCustomKeypad) {
      focusForKeypad({
        kind: 'order_qty',
        uid: newLine.uid,
        draftKey: qtyDraftKey,
        label: `Qty • ${newLine.itemCode}`,
      });
    }
    setPendingFocusQtyUid(newLine.uid);
  };

  const updateOrderNumeric = (uid: string, field: 'rate' | 'quantity', val: number) => {
    if (!activeRecord) return;
    setOrderRecords((prev) =>
      prev.map((r) =>
        r.id === activeRecord.id
          ? {
              ...r,
              status: 'open',
              items: r.items.map((row) =>
                row.uid === uid ? { ...row, [field]: Math.max(0, val) } : row
              ),
            }
          : r
      )
    );
  };

  const stepOrderQuantity = (uid: string, currentQty: number, delta: number) => {
    const nextQty = Math.max(0, Number((currentQty + delta).toFixed(2)));
    clearNumericDraft(`oqty-${uid}`);
    updateOrderNumeric(uid, 'quantity', nextQty);
  };

  const updateOrderCustomField = (uid: string, col: CustomColumnDef, val: string) => {
    if (!activeRecord) return;
    const sanitized = sanitizeByDataType(val, col.dataType);
    setOrderRecords((prev) =>
      prev.map((r) =>
        r.id === activeRecord.id
          ? {
              ...r,
              status: 'open',
              items: r.items.map((row) =>
                row.uid === uid
                  ? { ...row, customFields: { ...row.customFields, [col.name]: sanitized } }
                  : row
              ),
            }
          : r
      )
    );
  };

  const removeOrderRow = (uid: string, code: string) => {
    if (!activeRecord) return;
    confirmAction('Remove Row', `Remove "${code}" from this bill?`, () => {
      setOrderRecords((prev) =>
        prev.map((r) =>
          r.id === activeRecord.id
            ? { ...r, status: 'open', items: r.items.filter((i) => i.uid !== uid) }
            : r
        )
      );
    });
  };

  const handleApplyChargeTemplate = (template: StaticChargeTemplate) => {
    const newApplied: AppliedStaticCharge = {
      uid: `appchg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      templateId: template.id,
      name: template.name,
      operation: template.operation,
      value: template.defaultValue,
    };

    if (!activeRecord) {
      const rec = createNewBillOnDate(activeMfg.id, selectedDate);
      setOrderRecords((prev) =>
        prev.map((r) =>
          r.id === rec.id ? { ...r, status: 'open', appliedCharges: [newApplied] } : r
        )
      );
      return;
    }

    setOrderRecords((prev) =>
      prev.map((r) =>
        r.id === activeRecord.id
          ? { ...r, status: 'open', appliedCharges: [...r.appliedCharges, newApplied] }
          : r
      )
    );
    setIsSummaryCollapsed(false);
  };

  const updateAppliedChargeValue = (uid: string, val: number) => {
    if (!activeRecord) return;
    setOrderRecords((prev) =>
      prev.map((r) =>
        r.id === activeRecord.id
          ? {
              ...r,
              status: 'open',
              appliedCharges: r.appliedCharges.map((c) =>
                c.uid === uid ? { ...c, value: val } : c
              ),
            }
          : r
      )
    );
  };

  const removeAppliedCharge = (uid: string) => {
    if (!activeRecord) return;
    setOrderRecords((prev) =>
      prev.map((r) =>
        r.id === activeRecord.id
          ? {
              ...r,
              status: 'open',
              appliedCharges: r.appliedCharges.filter((c) => c.uid !== uid),
            }
          : r
      )
    );
  };

  // --- CUSTOM NUMERIC KEYPAD HANDLERS ---

  const focusForKeypad = (target: KeypadTarget) => {
    setKeypadTarget(target);
    setKeypadFreshFocus(true);
    if (uiSettings.useCustomKeypad) {
      setIsKeypadVisible(true);
    }
  };

  const getTargetCurrentString = (target: KeypadTarget): string => {
    if (!target) return '';
    if (target.kind === 'order_rate') {
      const row = activeRecord?.items.find((i) => i.uid === target.uid);
      return numDrafts[target.draftKey] ?? String(row?.rate ?? 0);
    }
    if (target.kind === 'order_qty') {
      const row = activeRecord?.items.find((i) => i.uid === target.uid);
      return numDrafts[target.draftKey] ?? String(row?.quantity ?? 0);
    }
    if (target.kind === 'order_custom') {
      const row = activeRecord?.items.find((i) => i.uid === target.uid);
      return row?.customFields[target.col.name] ?? '';
    }
    if (target.kind === 'charge_val') {
      const chg = activeRecord?.appliedCharges.find((c) => c.uid === target.uid);
      return numDrafts[target.draftKey] ?? String(chg?.value ?? 0);
    }
    if (target.kind === 'master_rate') {
      const item = activeMfg.items.find((i) => i.id === target.itemId);
      return numDrafts[target.draftKey] ?? String(item?.rate ?? 0);
    }
    if (target.kind === 'master_custom') {
      const item = activeMfg.items.find((i) => i.id === target.itemId);
      return item?.customFields[target.col.name] ?? '';
    }
    if (target.kind === 'template_val') {
      const tmpl = chargeTemplates.find((t) => t.id === target.templateId);
      return numDrafts[target.draftKey] ?? String(tmpl?.defaultValue ?? 0);
    }
    return '';
  };

  const handleKeypadPress = (key: KeypadKey) => {
    if (key === 'DONE') {
      if (keypadTarget && 'draftKey' in keypadTarget) {
        clearNumericDraft(keypadTarget.draftKey);
      }
      setKeypadTarget(null);
      setKeypadFreshFocus(false);
      return;
    }

    if (!keypadTarget) return;

    const current = getTargetCurrentString(keypadTarget);
    let nextStr = current;

    if (key === 'CLEAR') {
      nextStr = '';
      setKeypadFreshFocus(false);
    } else if (key === 'BACKSPACE') {
      nextStr = current.slice(0, -1);
      setKeypadFreshFocus(false);
    } else if (key === '.') {
      if (keypadFreshFocus) {
        nextStr = '0.';
      } else if (!current.includes('.')) {
        nextStr = current === '' ? '0.' : `${current}.`;
      }
      setKeypadFreshFocus(false);
    } else {
      if (keypadFreshFocus || current === '0') {
        nextStr = key === '00' ? '0' : key;
      } else {
        nextStr = `${current}${key}`;
      }
      setKeypadFreshFocus(false);
    }

    if (keypadTarget.kind === 'order_rate') {
      handleNumericDraftChange(keypadTarget.draftKey, nextStr, (n) =>
        updateOrderNumeric(keypadTarget.uid, 'rate', n)
      );
    } else if (keypadTarget.kind === 'order_qty') {
      handleNumericDraftChange(keypadTarget.draftKey, nextStr, (n) =>
        updateOrderNumeric(keypadTarget.uid, 'quantity', n)
      );
    } else if (keypadTarget.kind === 'order_custom') {
      updateOrderCustomField(keypadTarget.uid, keypadTarget.col, nextStr);
    } else if (keypadTarget.kind === 'charge_val') {
      handleNumericDraftChange(keypadTarget.draftKey, nextStr, (n) =>
        updateAppliedChargeValue(keypadTarget.uid, n)
      );
    } else if (keypadTarget.kind === 'master_rate') {
      handleNumericDraftChange(keypadTarget.draftKey, nextStr, (n) =>
        updateMasterItem(keypadTarget.itemId, 'rate', n)
      );
    } else if (keypadTarget.kind === 'master_custom') {
      updateMasterItemCustomField(keypadTarget.itemId, keypadTarget.col, nextStr);
    } else if (keypadTarget.kind === 'template_val') {
      handleNumericDraftChange(keypadTarget.draftKey, nextStr, (n) =>
        updateChargeTemplate(keypadTarget.templateId, 'defaultValue', n)
      );
    }
  };

  const isTargetFocused = (checkKey: string) => {
    if (!keypadTarget) return false;
    if ('draftKey' in keypadTarget) return keypadTarget.draftKey === checkKey;
    if (keypadTarget.kind === 'order_custom') {
      return `ocust-${keypadTarget.uid}-${keypadTarget.col.name}` === checkKey;
    }
    if (keypadTarget.kind === 'master_custom') {
      return `mcust-${keypadTarget.itemId}-${keypadTarget.col.name}` === checkKey;
    }
    return false;
  };

  // --- FILTERING & SORTING ---

  const filteredAndSortedMasterItems = useMemo(() => {
    const filtered = activeMfg.items.filter((item) => {
      const matchesCat =
        selectedCategory === 'ALL' || item.categoryName === selectedCategory;
      const matchesSeries =
        selectedSeries === 'ALL' || item.seriesName === selectedSeries;
      const matchesSearch = item.itemCode
        .toLowerCase()
        .includes(searchQuery.toLowerCase());
      return matchesCat && matchesSeries && matchesSearch;
    });

    if (!masterSort) return filtered;
    const { column, direction } = masterSort;
    const mult = direction === 'asc' ? 1 : -1;

    return [...filtered].sort((a, b) => {
      if (column === 'rate') return (a.rate - b.rate) * mult;
      if (column === 'itemCode') {
        return a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true, sensitivity: 'base' }) * mult;
      }
      if (column === 'categoryName') {
        return a.categoryName.localeCompare(b.categoryName, undefined, { numeric: true, sensitivity: 'base' }) * mult;
      }
      if (column === 'seriesName') {
        return a.seriesName.localeCompare(b.seriesName, undefined, { numeric: true, sensitivity: 'base' }) * mult;
      }
      const colDef = activeMfg.customColumns.find((c) => c.name === column);
      const valA = a.customFields[column] ?? '';
      const valB = b.customFields[column] ?? '';
      if (colDef?.dataType === 'numeric') {
        return ((parseFloat(valA) || 0) - (parseFloat(valB) || 0)) * mult;
      }
      return valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' }) * mult;
    });
  }, [activeMfg, selectedCategory, selectedSeries, searchQuery, masterSort]);

  const sortedOrderItems = useMemo(() => {
    const items = activeRecord?.items || [];
    if (!orderSort) return items;
    const { column, direction } = orderSort;
    const mult = direction === 'asc' ? 1 : -1;

    return [...items].sort((a, b) => {
      if (column === 'rate') return (a.rate - b.rate) * mult;
      if (column === 'quantity') return (a.quantity - b.quantity) * mult;
      if (column === 'cost') return (a.rate * a.quantity - b.rate * b.quantity) * mult;
      if (column === 'itemCode') {
        return a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true, sensitivity: 'base' }) * mult;
      }
      const colDef = activeMfg.customColumns.find((c) => c.name === column);
      const valA = a.customFields[column] ?? '';
      const valB = b.customFields[column] ?? '';
      if (colDef?.dataType === 'numeric') {
        return ((parseFloat(valA) || 0) - (parseFloat(valB) || 0)) * mult;
      }
      return valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' }) * mult;
    });
  }, [activeRecord, orderSort, activeMfg.customColumns]);

  const cellRefs = useRef<Record<string, any>>({});
  const totalCols = 2 + activeMfg.customColumns.length; // 0: Qty, 1: Rate, 2+: Custom Columns

  const focusCell = (rowIdx: number, colIdx: number) => {
    const target = cellRefs.current[`${rowIdx}-${colIdx}`];
    if (target?.focus) {
      target.focus();
    }
  };

  const handleCellKeyPress = (e: any, rowIdx: number, colIdx: number) => {
    const key = e.nativeEvent?.key;
    if (key === 'Tab') {
      e.preventDefault?.();
      const nextCol = colIdx + 1;
      if (nextCol < totalCols) {
        focusCell(rowIdx, nextCol);
      } else if (rowIdx + 1 < sortedOrderItems.length) {
        focusCell(rowIdx + 1, 0);
      }
    }
  };

  // --- CALENDAR & OVERVIEW DATA ---

  const calendarData = useMemo(() => {
    const base = new Date();
    base.setDate(1);
    base.setMonth(base.getMonth() + calendarMonthOffset);
    const year = base.getFullYear();
    const month = base.getMonth();
    const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
    const monthName = base.toLocaleString('default', { month: 'long', year: 'numeric' });
    const firstWeekday = base.getDay(); // 0 = Sun ... 6 = Sat
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const days: string[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      days.push(`${monthPrefix}-${String(d).padStart(2, '0')}`);
    }
    return { monthName, monthPrefix, firstWeekday, days };
  }, [calendarMonthOffset]);

  const mfgMonthRecords = useMemo(() => {
    return orderRecords
      .filter(
        (r) =>
          r.primaryMfgId === activeMfg.id && r.date.startsWith(calendarData.monthPrefix)
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [orderRecords, activeMfg.id, calendarData.monthPrefix]);

  const filteredOverviewRecords = useMemo(() => {
    if (overviewStatusFilter === 'ALL') return mfgMonthRecords;
    return mfgMonthRecords.filter((r) => r.status === overviewStatusFilter);
  }, [mfgMonthRecords, overviewStatusFilter]);

  const mfgDateStats = useMemo(() => {
    const map: Record<
      string,
      { openCount: number; closedCount: number; totalAmount: number; bills: OrderRecord[] }
    > = {};
    orderRecords.forEach((r) => {
      if (r.primaryMfgId !== activeMfg.id) return;
      if (!map[r.date]) {
        map[r.date] = { openCount: 0, closedCount: 0, totalAmount: 0, bills: [] };
      }
      if (r.status === 'closed') map[r.date].closedCount += 1;
      else map[r.date].openCount += 1;
      map[r.date].totalAmount += calculateRecordSummary(r).grandTotal;
      map[r.date].bills.push(r);
    });
    return map;
  }, [orderRecords, activeMfg.id]);

  // --- EXPORT MODAL ---

  const openExportModal = () => {
    setExportMfgIds(sortedCatalogs.map((c) => c.id));
    setExportDateMode('ALL');
    setExportSkippedDates([]);
    const allDates = Array.from(new Set(orderRecords.map((r) => r.date))).sort();
    setExportFromDate(allDates[0] || selectedDate);
    setExportToDate(allDates[allDates.length - 1] || selectedDate);
    setIsExportOpen(true);
  };

  const availableExportDates = useMemo(() => {
    const set = new Set<string>();
    orderRecords.forEach((r) => {
      if (!exportMfgIds.includes(r.primaryMfgId)) return;
      if (exportDateMode === 'RANGE') {
        if (exportFromDate && r.date < exportFromDate) return;
        if (exportToDate && r.date > exportToDate) return;
      }
      set.add(r.date);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [orderRecords, exportMfgIds, exportDateMode, exportFromDate, exportToDate]);

  const recordsToExport = useMemo(() => {
    return orderRecords
      .filter((r) => {
        if (!exportMfgIds.includes(r.primaryMfgId)) return false;
        if (exportDateMode === 'RANGE') {
          if (exportFromDate && r.date < exportFromDate) return false;
          if (exportToDate && r.date > exportToDate) return false;
        }
        if (exportSkippedDates.includes(r.date)) return false;
        return true;
      })
      .sort((a, b) => {
        const mfgA = catalogs.find((c) => c.id === a.primaryMfgId)?.name || '';
        const mfgB = catalogs.find((c) => c.id === b.primaryMfgId)?.name || '';
        const nameCmp = mfgA.localeCompare(mfgB, undefined, { sensitivity: 'base' });
        if (nameCmp !== 0) return nameCmp;
        return a.date.localeCompare(b.date);
      });
  }, [orderRecords, exportMfgIds, exportDateMode, exportFromDate, exportToDate, exportSkippedDates, catalogs]);

  const handleRunExportCSV = async () => {
    if (recordsToExport.length === 0) {
      Alert.alert('Nothing Selected', 'Select at least one manufacturer and date with bills.');
      return;
    }

    try {
      const escapeCSV = (val: string | number) => {
        const str = String(val ?? '');
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };

      const csvLines: string[] = [];
      let overallGrandTotal = 0;
      let overallTotalQty = 0;

      for (const rec of recordsToExport) {
        const mfg = catalogs.find((c) => c.id === rec.primaryMfgId) || activeMfg;
        const customCols = mfg.customColumns;
        const summary = calculateRecordSummary(rec);
        overallGrandTotal += summary.grandTotal;
        overallTotalQty += summary.totalQty;

        csvLines.push(
          [
            escapeCSV(mfg.name),
            escapeCSV(rec.title),
            escapeCSV(`Date: ${rec.date}`),
            escapeCSV(`Status: ${rec.status === 'closed' ? 'Closed' : 'Open'}`),
          ].join(',')
        );

        const headers = ['Product ID', 'Quantity (units)', 'Rate (Rs.)', 'Cost (Rs.)'];
        customCols.forEach((c) => headers.push(c.name));
        csvLines.push(headers.map(escapeCSV).join(','));

        rec.items.forEach((item) => {
          const row: (string | number)[] = [
            item.itemCode,
            item.quantity,
            item.rate,
            Number((item.rate * item.quantity).toFixed(2)),
          ];
          customCols.forEach((col) => {
            row.push(item.customFields[col.name] ?? col.defaultValue ?? '');
          });
          csvLines.push(row.map(escapeCSV).join(','));
        });

        csvLines.push(
          ['Subtotal', summary.totalQty, '', Number(summary.subtotal.toFixed(2))]
            .map(escapeCSV)
            .join(',')
        );

        summary.chargeBreakdown.forEach(({ charge, computedAmount }) => {
          const opDesc =
            charge.operation === 'PERCENT_ADD'
              ? `+${charge.value}%`
              : charge.operation === 'PERCENT_SUB'
              ? `-${charge.value}%`
              : charge.operation === 'FLAT_ADD'
              ? `+${charge.value} Rs.`
              : charge.operation === 'FLAT_SUB'
              ? `-${charge.value} Rs.`
              : `x${charge.value}`;
          csvLines.push(
            [charge.name, '', opDesc, Number(computedAmount.toFixed(2))]
              .map(escapeCSV)
              .join(',')
          );
        });

        csvLines.push(
          ['Total', summary.totalQty, '', Number(summary.grandTotal.toFixed(2))]
            .map(escapeCSV)
            .join(',')
        );
        csvLines.push('');
      }

      if (recordsToExport.length > 1) {
        csvLines.push(
          [
            'COMBINED EXPORT TOTAL',
            overallTotalQty,
            `${recordsToExport.length} Bills`,
            Number(overallGrandTotal.toFixed(2)),
          ]
            .map(escapeCSV)
            .join(',')
        );
      }

      const csvContent = csvLines.join('\n');
      const fileLabel =
        recordsToExport.length === 1
          ? `${recordsToExport[0].title.replace(/[^a-zA-Z0-9_-]/g, '_')}_${recordsToExport[0].date}`
          : `Bills_Export_${getTodayISO()}`;
      if (Platform.OS === 'web') {
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `${fileLabel}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        setIsExportOpen(false);
        return;
      }
      const baseDir =
        (FileSystem as any).cacheDirectory ||
        (FileSystem as any).documentDirectory ||
        'file:///data/user/0/host.exp.exponent/cache/';
      const fileUri = `${baseDir}${fileLabel}.csv`;

      await FileSystem.writeAsStringAsync(fileUri, csvContent, {
        encoding: FileSystem.EncodingType.UTF8,
      });

      setIsExportOpen(false);
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/csv',
          dialogTitle: `Export ${fileLabel}`,
        });
      } else {
        Alert.alert('Saved', `CSV saved to ${fileUri}`);
      }
    } catch (err) {
      Alert.alert('Export Error', String(err));
    }
  };

  const btnStyle = (bg: string, borderColor?: string) => ({
    backgroundColor: bg,
    paddingVertical: sc.btnPadV,
    paddingHorizontal: sc.btnPadH,
    borderRadius: 7,
    minHeight: sc.minTap,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    borderWidth: borderColor ? 1 : 0,
    borderColor: borderColor || 'transparent',
  });

  const inputStyle = (focused = false) => ({
    backgroundColor: theme.inputBg,
    borderColor: focused ? '#f59e0b' : theme.inputBorder,
    borderWidth: focused ? 2 : 1,
    borderRadius: 7,
    paddingVertical: sc.inputPadV,
    paddingHorizontal: sc.inputPadH,
    fontSize: sc.fontSm,
    color: theme.textPrimary,
    minHeight: sc.minTap - 2,
  });

  const assignPickerItem = useMemo(
    () => activeMfg.items.find((i) => i.id === assignPickerItemId) || null,
    [activeMfg.items, assignPickerItemId]
  );

  const todayISO = getTodayISO();
  const monthClosedCount = mfgMonthRecords.filter((r) => r.status === 'closed').length;
  const monthOpenCount = mfgMonthRecords.filter((r) => r.status !== 'closed').length;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.outerBg,
        paddingTop: isFullscreen ? Math.max(insets.top, 4) : Math.max(insets.top, 8),
        paddingBottom: Math.max(insets.bottom, 6),
        paddingLeft: Math.max(insets.left, 8),
        paddingRight: Math.max(insets.right, 8),
      }}
    >
      <StatusBar style={theme.statusBarStyle} hidden={isFullscreen} />

      <View
        style={{
          flex: 1,
          backgroundColor: theme.panelBg,
          borderRadius: 10,
          overflow: 'hidden',
          borderWidth: 1,
          borderColor: theme.mfgStripBorder,
        }}
      >
        {/* ROW 1: STATIC APP NAVIGATION BAR */}
        <View
          style={{
            backgroundColor: theme.navBg,
            paddingHorizontal: 10,
            paddingVertical: sc.barPadV,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              onPress={onGoHome}
              disabled={!onGoHome}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              {onGoHome && (
                <Text style={{ color: '#f59e0b', fontSize: sc.fontMd, fontWeight: '800' }}>
                  ⌂
                </Text>
              )}
              <Text style={{ color: theme.navText, fontSize: sc.fontLg, fontWeight: '800' }}>
                BSLS Catalog
              </Text>
            </TouchableOpacity>

            {viewMode === 'WORKSPACE' && (
              <>
                <TouchableOpacity
                  onPress={handleReturnToCalendar}
                  style={btnStyle('#334155', '#64748b')}
                >
                  <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '800' }}>
                    ← Calendar
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setShowSidebar(!showSidebar)}
                  style={btnStyle('#334155', '#475569')}
                >
                  <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '700' }}>
                    {showSidebar ? '◀ Hide List' : '▶ Show List'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
            <TouchableOpacity onPress={openExportModal} style={btnStyle(theme.successBg)}>
              <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '700' }}>
                ⬇ Export
              </Text>
            </TouchableOpacity>

            {viewMode !== 'CALENDAR_OVERVIEW' && (
              <TouchableOpacity
                onPress={() => setIsKeypadVisible((v) => !v)}
                style={btnStyle(isKeypadVisible ? theme.accentBg : '#1e293b', '#475569')}
              >
                <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '700' }}>
                  🔢 {isKeypadVisible ? 'Hide Pad' : 'Keypad'}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => setIsFullscreen(!isFullscreen)}
              style={btnStyle(isFullscreen ? '#4f46e5' : '#1e293b', '#475569')}
            >
              <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '700' }}>
                {isFullscreen ? '⛶ Exit' : '⛶ Full'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setKeypadTarget(null);
                setIsKeypadVisible(false);
                setViewMode(
                  viewMode === 'MASTER_EDITOR' ? 'CALENDAR_OVERVIEW' : 'MASTER_EDITOR'
                );
              }}
              style={btnStyle(
                viewMode === 'MASTER_EDITOR' ? '#d97706' : '#1e293b',
                viewMode === 'MASTER_EDITOR' ? '#fbbf24' : '#475569'
              )}
            >
              <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '700' }}>
                {viewMode === 'MASTER_EDITOR' ? '← Calendar' : '✎ Edit Catalog'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setIsSettingsOpen(true)}
              style={btnStyle('#1e293b', '#475569')}
            >
              <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '700' }}>
                ⚙ Settings
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ROW 2: DEDICATED SINGLE-LINE HORIZONTAL MANUFACTURERS STRIP */}
        <View
          style={{
            backgroundColor: theme.mfgStripBg,
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderColor: theme.mfgStripBorder,
            paddingVertical: Math.max(4, sc.barPadV - 1),
            paddingHorizontal: 10,
          }}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Text
              style={{
                color: '#94a3b8',
                fontSize: sc.fontXs,
                fontWeight: '700',
                marginRight: 2,
              }}
            >
              MANUFACTURERS:
            </Text>
            {sortedCatalogs.map((mfg) => {
              const isActive = mfg.id === activeMfg.id;
              const openCount = orderRecords.filter(
                (r) => r.primaryMfgId === mfg.id && r.status !== 'closed'
              ).length;
              return (
                <TouchableOpacity
                  key={mfg.id}
                  onPress={() => handleSelectManufacturer(mfg.id)}
                  style={{
                    backgroundColor: isActive ? theme.accentBg : 'rgba(255,255,255,0.08)',
                    borderColor: isActive ? theme.accentBg : 'rgba(255,255,255,0.18)',
                    borderWidth: 1,
                    paddingVertical: Math.max(3, sc.btnPadV - 1),
                    paddingHorizontal: sc.btnPadH + 2,
                    borderRadius: 18,
                    minHeight: Math.max(24, sc.minTap - 2),
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Text
                    style={{
                      color: '#ffffff',
                      fontSize: sc.fontSm,
                      fontWeight: isActive ? '800' : '600',
                    }}
                  >
                    {mfg.name}
                  </Text>
                  {openCount > 0 && (
                    <View
                      style={{
                        backgroundColor: 'rgba(148, 163, 184, 0.35)',
                        borderRadius: 10,
                        paddingHorizontal: 5,
                        paddingVertical: 1,
                      }}
                    >
                      <Text style={{ color: '#e2e8f0', fontSize: Math.max(9, sc.fontXs - 1), fontWeight: '800' }}>
                        ○{openCount}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* MODE 0: MANUFACTURER CALENDAR OVERVIEW (AT-A-GLANCE BILLS BY DATE) */}
        {viewMode === 'CALENDAR_OVERVIEW' ? (
          <View style={{ flex: 1, flexDirection: isLandscape ? 'row' : 'column', backgroundColor: theme.surfaceBg }}>
            {/* LEFT / TOP: Interactive Monthly Calendar Grid */}
            <View
              style={{
                flex: isLandscape ? 1.35 : 1.15,
                padding: 10,
                borderRightWidth: isLandscape ? 1 : 0,
                borderBottomWidth: isLandscape ? 0 : 1,
                borderColor: theme.border,
              }}
            >
              {/* Month Navigation Header */}
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => setCalendarMonthOffset((p) => p - 1)}
                    style={btnStyle(theme.pillBg)}
                  >
                    <Text style={{ color: theme.pillText, fontWeight: '800', fontSize: sc.fontSm }}>
                      ◀
                    </Text>
                  </TouchableOpacity>

                  <View>
                    <Text style={{ fontSize: sc.fontLg, fontWeight: '900', color: theme.textPrimary }}>
                      {calendarData.monthName}
                    </Text>
                    <Text style={{ fontSize: sc.fontXs, color: theme.textMuted, fontWeight: '700' }}>
                      {activeMfg.name} — Tap any day to view or create a bill
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => setCalendarMonthOffset((p) => p + 1)}
                    style={btnStyle(theme.pillBg)}
                  >
                    <Text style={{ color: theme.pillText, fontWeight: '800', fontSize: sc.fontSm }}>
                      ▶
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => setCalendarMonthOffset(0)}
                    style={btnStyle(theme.pillBg)}
                  >
                    <Text style={{ color: theme.pillText, fontSize: sc.fontXs, fontWeight: '800' }}>
                      This Month
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleOpenDateFromCalendar(todayISO)}
                    style={btnStyle(theme.accentBg)}
                  >
                    <Text style={{ color: theme.accentText, fontSize: sc.fontXs, fontWeight: '800' }}>
                      Open Today ({todayISO.slice(5)})
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Legend */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  marginBottom: 8,
                  paddingHorizontal: 6,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: theme.panelBg,
                  borderWidth: 1,
                  borderColor: theme.border,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <View
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 3,
                      backgroundColor: theme.successBg,
                    }}
                  />
                  <Text style={{ fontSize: sc.fontXs, fontWeight: '700', color: theme.textPrimary }}>
                    ✓ Closed / Confirmed
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <View
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 3,
                      backgroundColor: theme.pillBg,
                      borderWidth: 1,
                      borderStyle: 'dashed',
                      borderColor: theme.textMuted,
                    }}
                  />
                  <Text style={{ fontSize: sc.fontXs, fontWeight: '700', color: theme.textMuted }}>
                    ○ Open (Draft / Unconfirmed)
                  </Text>
                </View>
              </View>

              {/* Weekday Headers */}
              <View style={{ flexDirection: 'row', marginBottom: 4 }}>
                {WEEKDAYS.map((wd) => (
                  <Text
                    key={wd}
                    style={{
                      width: '14.28%',
                      textAlign: 'center',
                      fontSize: sc.fontXs,
                      fontWeight: '800',
                      color: theme.textMuted,
                    }}
                  >
                    {wd}
                  </Text>
                ))}
              </View>

              {/* Calendar Grid */}
              <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {Array.from({ length: calendarData.firstWeekday }).map((_, idx) => (
                    <View key={`blank-${idx}`} style={{ width: '14.28%', padding: 2 }} />
                  ))}

                  {calendarData.days.map((isoDate) => {
                    const dayNum = Number(isoDate.split('-')[2]);
                    const stats = mfgDateStats[isoDate];
                    const isToday = isoDate === todayISO;
                    const hasBills = !!stats;
                    const onlyOpen = hasBills && stats.openCount > 0 && stats.closedCount === 0;
                    const onlyClosed = hasBills && stats.closedCount > 0 && stats.openCount === 0;
                    const hasBoth = hasBills && stats.closedCount > 0 && stats.openCount > 0;

                    return (
                      <View key={isoDate} style={{ width: '14.28%', padding: 2 }}>
                        <TouchableOpacity
                          onPress={() => handleOpenDateFromCalendar(isoDate)}
                          style={{
                            minHeight: isLandscape ? 58 : 52,
                            borderRadius: 8,
                            padding: 4,
                            justifyContent: 'space-between',
                            borderWidth: isToday ? 2 : 1,
                            borderStyle: onlyOpen ? 'dashed' : 'solid',
                            backgroundColor: onlyClosed
                              ? theme.chargeBg
                              : onlyOpen
                              ? theme.pillBg
                              : hasBoth
                              ? theme.cardBg
                              : theme.panelBg,
                            borderColor: isToday
                              ? '#f59e0b'
                              : onlyClosed
                              ? theme.successBg
                              : onlyOpen
                              ? theme.textMuted
                              : hasBoth
                              ? theme.accentBg
                              : theme.border,
                            opacity: onlyOpen ? 0.72 : 1,
                          }}
                        >
                          <View
                            style={{
                              flexDirection: 'row',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                            }}
                          >
                            <Text
                              style={{
                                fontSize: sc.fontSm,
                                fontWeight: isToday || hasBills ? '900' : '600',
                                color: onlyOpen
                                  ? theme.textMuted
                                  : onlyClosed
                                  ? theme.totalText
                                  : theme.textPrimary,
                              }}
                            >
                              {dayNum}
                            </Text>
                            {isToday && (
                              <View
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: 3,
                                  backgroundColor: '#f59e0b',
                                }}
                              />
                            )}
                          </View>

                          {hasBills ? (
                            <View style={{ gap: 2 }}>
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2 }}>
                                {stats.closedCount > 0 && (
                                  <View
                                    style={{
                                      backgroundColor: theme.successBg,
                                      borderRadius: 4,
                                      paddingHorizontal: 4,
                                      paddingVertical: 1,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        color: '#ffffff',
                                        fontSize: Math.max(8, sc.fontXs - 2),
                                        fontWeight: '800',
                                      }}
                                    >
                                      ✓{stats.closedCount}
                                    </Text>
                                  </View>
                                )}
                                {stats.openCount > 0 && (
                                  <View
                                    style={{
                                      backgroundColor: '#64748b',
                                      borderRadius: 4,
                                      paddingHorizontal: 4,
                                      paddingVertical: 1,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        color: '#ffffff',
                                        fontSize: Math.max(8, sc.fontXs - 2),
                                        fontWeight: '800',
                                      }}
                                    >
                                      ○{stats.openCount}
                                    </Text>
                                  </View>
                                )}
                              </View>
                              <Text
                                numberOfLines={1}
                                style={{
                                  fontSize: Math.max(8, sc.fontXs - 2),
                                  fontWeight: '700',
                                  color: onlyOpen ? theme.textMuted : theme.textSecondary,
                                }}
                              >
                                ₹{formatNum(stats.totalAmount)}
                              </Text>
                            </View>
                          ) : (
                            <Text style={{ fontSize: 9, color: theme.border }}>—</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            </View>

            {/* RIGHT / BOTTOM: Month Bills At-a-Glance List */}
            <View
              style={{
                flex: 1,
                backgroundColor: theme.panelBg,
                padding: 10,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <View>
                  <Text style={{ fontSize: sc.fontMd, fontWeight: '900', color: theme.textPrimary }}>
                    Bills in {calendarData.monthName}
                  </Text>
                  <Text style={{ fontSize: sc.fontXs, color: theme.textMuted, fontWeight: '700' }}>
                    ✓ {monthClosedCount} Closed • ○ {monthOpenCount} Open
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => {
                    const rec = createNewBillOnDate(activeMfg.id, todayISO);
                    handleOpenDateFromCalendar(todayISO, rec.id);
                  }}
                  style={btnStyle(theme.tableHeaderBg)}
                >
                  <Text style={{ color: theme.tableHeaderText, fontSize: sc.fontXs, fontWeight: '800' }}>
                    + New Bill Today
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Status Filter Pills */}
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                {(
                  [
                    { key: 'ALL', label: `All (${mfgMonthRecords.length})` },
                    { key: 'open', label: `○ Open (${monthOpenCount})` },
                    { key: 'closed', label: `✓ Closed (${monthClosedCount})` },
                  ] as const
                ).map((f) => {
                  const active = overviewStatusFilter === f.key;
                  return (
                    <TouchableOpacity
                      key={f.key}
                      onPress={() => setOverviewStatusFilter(f.key)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 6,
                        borderWidth: 1,
                        backgroundColor: active ? theme.accentBg : theme.surfaceBg,
                        borderColor: active ? theme.accentBg : theme.border,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: sc.fontXs,
                          fontWeight: '800',
                          color: active ? theme.accentText : theme.textSecondary,
                        }}
                      >
                        {f.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {filteredOverviewRecords.length === 0 ? (
                <View
                  style={{
                    flex: 1,
                    justifyContent: 'center',
                    alignItems: 'center',
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: theme.border,
                    borderRadius: 8,
                    padding: 16,
                  }}
                >
                  <Text style={{ fontSize: sc.fontSm, fontWeight: '700', color: theme.textMuted, textAlign: 'center' }}>
                    No bills found for {activeMfg.name} in {calendarData.monthName}.
                  </Text>
                  <Text style={{ fontSize: sc.fontXs, color: theme.textMuted, marginTop: 4, textAlign: 'center' }}>
                    Tap any date on the calendar to start a bill.
                  </Text>
                </View>
              ) : (
                <FlatList
                  data={filteredOverviewRecords}
                  keyExtractor={(item) => item.id}
                  contentContainerStyle={{ paddingBottom: 16 }}
                  renderItem={({ item }) => {
                    const summary = calculateRecordSummary(item);
                    const isClosed = item.status === 'closed';
                    return (
                      <TouchableOpacity
                        onPress={() => handleOpenDateFromCalendar(item.date, item.id)}
                        style={{
                          backgroundColor: isClosed ? theme.surfaceBg : theme.pillBg,
                          borderColor: isClosed ? theme.successBg : theme.textMuted,
                          borderWidth: 1,
                          borderLeftWidth: 4,
                          borderStyle: isClosed ? 'solid' : 'dashed',
                          borderRadius: 8,
                          padding: 10,
                          marginBottom: 7,
                          opacity: isClosed ? 1 : 0.72,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: 4,
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={{
                              fontSize: sc.fontMd,
                              fontWeight: '800',
                              color: isClosed ? theme.textPrimary : theme.textSecondary,
                              flex: 1,
                              paddingRight: 8,
                            }}
                          >
                            {item.title}
                          </Text>

                          <View
                            style={{
                              backgroundColor: isClosed ? theme.successBg : '#64748b',
                              paddingHorizontal: 7,
                              paddingVertical: 2,
                              borderRadius: 10,
                            }}
                          >
                            <Text
                              style={{
                                color: '#ffffff',
                                fontSize: Math.max(9, sc.fontXs - 1),
                                fontWeight: '800',
                              }}
                            >
                              {isClosed ? '✓ Closed' : '○ Open'}
                            </Text>
                          </View>
                        </View>

                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ fontSize: sc.fontXs, color: theme.textMuted, fontWeight: '700' }}>
                            📅 {item.date} • {item.items.length} items ({formatNum(summary.totalQty)} qty)
                          </Text>
                          <Text
                            style={{
                              fontSize: sc.fontSm,
                              fontWeight: '900',
                              color: isClosed ? theme.totalText : theme.textSecondary,
                            }}
                          >
                            ₹{formatNum(summary.grandTotal)}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  }}
                />
              )}
            </View>
          </View>
        ) : viewMode === 'MASTER_EDITOR' ? (
          /* MODE 1: MASTER CATALOG & EXTRA CHARGES EDITOR */
          <ScrollView style={{ flex: 1, backgroundColor: theme.surfaceBg, padding: 10 }}>
            <View
              style={{
                backgroundColor: theme.panelBg,
                borderColor: theme.border,
                borderWidth: 1,
                borderRadius: 8,
                padding: 8,
                marginBottom: 8,
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <View>
                  <Text style={{ fontSize: sc.fontXs, color: theme.textMuted, fontWeight: '700' }}>
                    ACTIVE MANUFACTURER
                  </Text>
                  <Text style={{ fontSize: sc.fontLg, fontWeight: '800', color: theme.textPrimary }}>
                    {activeMfg.name}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => {
                    setRenameTarget({ kind: 'mfg', currentName: activeMfg.name });
                    setRenameInputVal(activeMfg.name);
                  }}
                  style={btnStyle(theme.pillBg)}
                >
                  <Text style={{ color: theme.pillText, fontSize: sc.fontXs, fontWeight: '800' }}>
                    ✎ Rename
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    setRenameTarget({ kind: 'clone_mfg', currentName: activeMfg.name });
                    setRenameInputVal(`${activeMfg.name} Copy`);
                  }}
                  style={btnStyle('#0284c7')}
                >
                  <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '800' }}>
                    📋 Clone Data
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleRequestDeleteManufacturer}
                  style={btnStyle(theme.dangerBg, theme.dangerText)}
                >
                  <Text style={{ color: theme.dangerText, fontSize: sc.fontXs, fontWeight: '800' }}>
                    🗑 Delete Manufacturer
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TextInput
                  placeholder="New Manufacturer Name..."
                  placeholderTextColor={theme.textMuted}
                  value={newMfgName}
                  onChangeText={setNewMfgName}
                  style={[inputStyle(), { width: cw(165) }]}
                />
                <TouchableOpacity onPress={handleAddManufacturer} style={btnStyle(theme.accentBg)}>
                  <Text style={{ color: theme.accentText, fontSize: sc.fontSm, fontWeight: '700' }}>
                    + Add Manufacturer
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* COMPACT & MINIMIZABLE Extra Charges & Discounts Setup */}
            <View
              style={{
                backgroundColor: theme.chargeBg,
                borderColor: theme.chargeBorder,
                borderWidth: 1,
                borderRadius: 8,
                paddingHorizontal: 8,
                paddingVertical: 6,
                marginBottom: 8,
              }}
            >
              <TouchableOpacity
                onPress={() => setIsEditorChargesMinimized((v) => !v)}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: Math.max(10, sc.fontSm - 1), fontWeight: '800', color: theme.chargeText }}>
                  Extra Charges & Discounts ({chargeTemplates.length})
                </Text>
                <Text style={{ fontSize: Math.max(10, sc.fontXs), fontWeight: '800', color: theme.chargeText }}>
                  {isEditorChargesMinimized ? '▲ Expand' : '▼ Minimize'}
                </Text>
              </TouchableOpacity>

              {!isEditorChargesMinimized && (
                <View style={{ marginTop: 6 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: 4,
                      marginBottom: 6,
                    }}
                  >
                    <TextInput
                      placeholder="Name (GST, Delivery)"
                      placeholderTextColor={theme.textMuted}
                      value={newChargeName}
                      onChangeText={setNewChargeName}
                      style={{
                        backgroundColor: theme.inputBg,
                        borderColor: theme.inputBorder,
                        borderWidth: 1,
                        borderRadius: 6,
                        paddingVertical: 3,
                        paddingHorizontal: 6,
                        fontSize: Math.max(10, sc.fontXs),
                        color: theme.textPrimary,
                        width: 125,
                      }}
                    />
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3 }}>
                      {CHARGE_OPS.map((op) => {
                        const selected = newChargeOp === op;
                        return (
                          <TouchableOpacity
                            key={op}
                            onPress={() => setNewChargeOp(op)}
                            style={{
                              backgroundColor: selected ? theme.accentBg : theme.surfaceBg,
                              borderColor: selected ? theme.accentBg : theme.border,
                              borderWidth: 1,
                              paddingVertical: 3,
                              paddingHorizontal: 6,
                              borderRadius: 5,
                            }}
                          >
                            <Text
                              style={{
                                color: selected ? theme.accentText : theme.textPrimary,
                                fontSize: Math.max(9, sc.fontXs - 1),
                                fontWeight: '700',
                              }}
                            >
                              {OPERATION_LABELS[op]}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <TextInput
                      placeholder="Val"
                      placeholderTextColor={theme.textMuted}
                      keyboardType="numeric"
                      value={newChargeVal}
                      onChangeText={(v) => setNewChargeVal(sanitizeNumericInput(v))}
                      style={{
                        backgroundColor: theme.inputBg,
                        borderColor: theme.inputBorder,
                        borderWidth: 1,
                        borderRadius: 6,
                        paddingVertical: 3,
                        paddingHorizontal: 6,
                        fontSize: Math.max(10, sc.fontXs),
                        color: theme.textPrimary,
                        width: 55,
                      }}
                    />
                    <TouchableOpacity
                      onPress={handleAddChargeTemplate}
                      style={{
                        backgroundColor: '#d97706',
                        paddingVertical: 4,
                        paddingHorizontal: 8,
                        borderRadius: 6,
                      }}
                    >
                      <Text style={{ color: '#ffffff', fontSize: Math.max(10, sc.fontXs), fontWeight: '700' }}>
                        + Save
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
                  >
                    {chargeTemplates.map((t) => {
                      const draftKey = `tmpl-${t.id}`;
                      return (
                        <View
                          key={t.id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: theme.surfaceBg,
                            borderColor: theme.chargeBorder,
                            borderWidth: 1,
                            borderRadius: 6,
                            paddingHorizontal: 6,
                            paddingVertical: 2,
                            gap: 4,
                          }}
                        >
                          <TextInput
                            value={t.name}
                            onChangeText={(v) => updateChargeTemplate(t.id, 'name', v)}
                            style={{
                              fontWeight: '700',
                              color: theme.textPrimary,
                              fontSize: Math.max(10, sc.fontXs),
                              minWidth: 55,
                              paddingVertical: 1,
                              borderBottomWidth: 1,
                              borderColor: theme.border,
                            }}
                          />
                          <TouchableOpacity
                            onPress={() => cycleChargeTemplateOp(t.id)}
                            style={{
                              backgroundColor: theme.chargeBg,
                              borderColor: theme.chargeBorder,
                              borderWidth: 1,
                              paddingHorizontal: 5,
                              paddingVertical: 2,
                              borderRadius: 4,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: Math.max(9, sc.fontXs - 1),
                                fontWeight: '800',
                                color: theme.chargeText,
                              }}
                            >
                              {OPERATION_SHORT[t.operation]}
                            </Text>
                          </TouchableOpacity>
                          <TextInput
                            keyboardType="numeric"
                            showSoftInputOnFocus={!uiSettings.useCustomKeypad}
                            onFocus={() =>
                              focusForKeypad({
                                kind: 'template_val',
                                templateId: t.id,
                                draftKey,
                                label: t.name,
                              })
                            }
                            value={numDrafts[draftKey] ?? String(t.defaultValue)}
                            onChangeText={(v) =>
                              handleNumericDraftChange(draftKey, v, (n) =>
                                updateChargeTemplate(t.id, 'defaultValue', n)
                              )
                            }
                            onBlur={() => clearNumericDraft(draftKey)}
                            style={{
                              backgroundColor: theme.inputBg,
                              borderColor: isTargetFocused(draftKey) ? '#f59e0b' : theme.inputBorder,
                              borderWidth: isTargetFocused(draftKey) ? 2 : 1,
                              borderRadius: 5,
                              paddingVertical: 1,
                              paddingHorizontal: 4,
                              fontSize: Math.max(10, sc.fontXs),
                              color: theme.textPrimary,
                              width: 44,
                              textAlign: 'center',
                            }}
                          />
                          <TouchableOpacity
                            onPress={() => deleteChargeTemplate(t.id, t.name)}
                            style={{
                              backgroundColor: theme.dangerBg,
                              paddingHorizontal: 5,
                              paddingVertical: 2,
                              borderRadius: 4,
                            }}
                          >
                            <Text style={{ color: theme.dangerText, fontWeight: '800', fontSize: 10 }}>
                              ✕
                            </Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </View>

            {/* Hierarchy Setup: Product Category -> Series -> Custom Columns -> Add Product */}
            <View
              style={{
                backgroundColor: theme.panelBg,
                borderColor: theme.border,
                borderWidth: 1,
                borderRadius: 8,
                padding: 10,
                marginBottom: 10,
              }}
            >
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Text style={{ fontSize: sc.fontSm, fontWeight: '800', color: theme.textPrimary }}>
                  Product Category:
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                >
                  <TouchableOpacity
                    onPress={() => handleSelectCategory('ALL')}
                    style={btnStyle(selectedCategory === 'ALL' ? theme.accentBg : theme.pillBg)}
                  >
                    <Text
                      style={{
                        color: selectedCategory === 'ALL' ? theme.accentText : theme.pillText,
                        fontSize: sc.fontSm,
                        fontWeight: '700',
                      }}
                    >
                      All
                    </Text>
                  </TouchableOpacity>

                  {activeMfg.categories.map((cat) => {
                    const active = selectedCategory === cat.name;
                    return (
                      <View
                        key={cat.id}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: active ? theme.accentBg : theme.surfaceBg,
                          borderColor: active ? theme.accentBg : theme.border,
                          borderWidth: 1,
                          borderRadius: 7,
                          paddingHorizontal: 8,
                          minHeight: sc.minTap,
                          gap: 6,
                        }}
                      >
                        <TouchableOpacity onPress={() => handleSelectCategory(cat.name)}>
                          <Text
                            style={{
                              fontSize: sc.fontSm,
                              fontWeight: '700',
                              color: active ? theme.accentText : theme.textPrimary,
                            }}
                          >
                            {cat.name}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setRenameTarget({ kind: 'category', currentName: cat.name });
                            setRenameInputVal(cat.name);
                          }}
                        >
                          <Text
                            style={{
                              color: active ? '#fde68a' : theme.textMuted,
                              fontWeight: '800',
                              fontSize: sc.fontXs,
                            }}
                          >
                            ✎
                          </Text>
                        </TouchableOpacity>
                        {activeMfg.categories.length > 1 && (
                          <TouchableOpacity onPress={() => handleRemoveCategory(cat.name)}>
                            <Text style={{ color: active ? '#fecaca' : theme.dangerText, fontWeight: '800' }}>
                              ✕
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}

                  <TextInput
                    placeholder="New Category (e.g. Tyres)..."
                    placeholderTextColor={theme.textMuted}
                    value={newCategoryName}
                    onChangeText={setNewCategoryName}
                    onSubmitEditing={handleAddCategory}
                    style={[inputStyle(), { width: cw(155) }]}
                  />
                  <TouchableOpacity onPress={handleAddCategory} style={btnStyle(theme.accentBg)}>
                    <Text style={{ color: theme.accentText, fontSize: sc.fontSm, fontWeight: '700' }}>
                      + Add Category
                    </Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 6,
                  paddingTop: 8,
                  paddingBottom: 8,
                  borderTopWidth: 1,
                  borderColor: theme.border,
                }}
              >
                <Text style={{ fontSize: sc.fontSm, fontWeight: '800', color: theme.textSecondary }}>
                  Series ({activeCategoryObj ? activeCategoryObj.name : activeMfg.categories[0]?.name}):
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                >
                  <TouchableOpacity
                    onPress={() => handleSelectSeries('ALL')}
                    style={btnStyle(selectedSeries === 'ALL' ? theme.tableHeaderBg : theme.pillBg)}
                  >
                    <Text
                      style={{
                        color: selectedSeries === 'ALL' ? theme.tableHeaderText : theme.pillText,
                        fontSize: sc.fontSm,
                        fontWeight: '700',
                      }}
                    >
                      All Series
                    </Text>
                  </TouchableOpacity>

                  {(activeCategoryObj || activeMfg.categories[0])?.series.map((ser) => {
                    const catName = (activeCategoryObj || activeMfg.categories[0]).name;
                    const active = selectedSeries === ser && selectedCategory === catName;
                    return (
                      <View
                        key={`${catName}-${ser}`}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: active ? theme.tableHeaderBg : theme.surfaceBg,
                          borderColor: active ? theme.tableHeaderBg : theme.border,
                          borderWidth: 1,
                          borderRadius: 7,
                          paddingHorizontal: 8,
                          minHeight: sc.minTap,
                          gap: 6,
                        }}
                      >
                        <TouchableOpacity
                          onPress={() => {
                            if (selectedCategory !== catName) setSelectedCategory(catName);
                            handleSelectSeries(ser);
                          }}
                        >
                          <Text
                            style={{
                              fontSize: sc.fontSm,
                              fontWeight: '700',
                              color: active ? theme.tableHeaderText : theme.textPrimary,
                            }}
                          >
                            {ser}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setRenameTarget({ kind: 'series', catName, currentName: ser });
                            setRenameInputVal(ser);
                          }}
                        >
                          <Text
                            style={{
                              color: active ? '#fde68a' : theme.textMuted,
                              fontWeight: '800',
                              fontSize: sc.fontXs,
                            }}
                          >
                            ✎
                          </Text>
                        </TouchableOpacity>
                        {(activeCategoryObj || activeMfg.categories[0]).series.length > 1 && (
                          <TouchableOpacity onPress={() => handleRemoveSeries(catName, ser)}>
                            <Text style={{ color: active ? '#fecaca' : theme.dangerText, fontWeight: '800' }}>
                              ✕
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}

                  <TextInput
                    placeholder="New Series..."
                    placeholderTextColor={theme.textMuted}
                    value={newSeriesName}
                    onChangeText={setNewSeriesName}
                    onSubmitEditing={handleAddSeries}
                    style={[inputStyle(), { width: cw(125) }]}
                  />
                  <TouchableOpacity onPress={handleAddSeries} style={btnStyle(theme.tableHeaderBg)}>
                    <Text style={{ color: theme.tableHeaderText, fontSize: sc.fontSm, fontWeight: '700' }}>
                      + Add Series
                    </Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingTop: 8,
                  borderTopWidth: 1,
                  borderColor: theme.border,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                  <TextInput
                    placeholder="New Column Name..."
                    placeholderTextColor={theme.textMuted}
                    value={newMasterColName}
                    onChangeText={setNewMasterColName}
                    style={[inputStyle(), { width: cw(135) }]}
                  />
                  <TextInput
                    placeholder="Default Val (opt)"
                    placeholderTextColor={theme.textMuted}
                    value={newMasterColDefault}
                    onChangeText={(v) =>
                      setNewMasterColDefault(sanitizeByDataType(v, newMasterColType))
                    }
                    keyboardType={newMasterColType === 'numeric' ? 'numeric' : 'default'}
                    style={[inputStyle(), { width: cw(120) }]}
                  />
                  {DATA_TYPES.map((dt) => {
                    const active = newMasterColType === dt;
                    return (
                      <TouchableOpacity
                        key={dt}
                        onPress={() => setNewMasterColType(dt)}
                        style={btnStyle(
                          active ? theme.accentBg : theme.surfaceBg,
                          active ? theme.accentBg : theme.border
                        )}
                      >
                        <Text
                          style={{
                            color: active ? theme.accentText : theme.textPrimary,
                            fontSize: sc.fontXs,
                            fontWeight: '700',
                          }}
                        >
                          {DATA_TYPE_SHORT[dt]}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity onPress={handleAddMasterColumn} style={btnStyle(theme.successBg)}>
                    <Text style={{ color: '#ffffff', fontSize: sc.fontSm, fontWeight: '700' }}>
                      + Add Column
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity onPress={handleAddNewMasterItem} style={btnStyle('#4f46e5')}>
                  <Text style={{ color: '#ffffff', fontSize: sc.fontSm, fontWeight: '700' }}>
                    + Add New Product
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Editable Master Products Table */}
            <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
              <View style={{ minWidth: '100%', paddingBottom: 80 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    backgroundColor: theme.tableHeaderBg,
                    paddingVertical: sc.rowPadV,
                    paddingHorizontal: 8,
                    borderTopLeftRadius: 8,
                    borderTopRightRadius: 8,
                    alignItems: 'center',
                  }}
                >
                  <TouchableOpacity
                    onPress={() => setMasterSort(cycleSort(masterSort, 'itemCode'))}
                    style={{ width: cw(108) }}
                  >
                    <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                      Product ID{getSortArrow(masterSort, 'itemCode')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setMasterSort(cycleSort(masterSort, 'categoryName'))}
                    style={{ width: cw(120) }}
                  >
                    <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                      Category{getSortArrow(masterSort, 'categoryName')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setMasterSort(cycleSort(masterSort, 'seriesName'))}
                    style={{ width: cw(115) }}
                  >
                    <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                      Series{getSortArrow(masterSort, 'seriesName')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setMasterSort(cycleSort(masterSort, 'rate'))}
                    style={{ width: cw(100) }}
                  >
                    <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                      Rate (Rs.){getSortArrow(masterSort, 'rate')}
                    </Text>
                  </TouchableOpacity>

                  {activeMfg.customColumns.map((col) => (
                    <View key={col.name} style={{ width: cw(150), paddingRight: 8 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: 3,
                        }}
                      >
                        <TouchableOpacity
                          onPress={() => setMasterSort(cycleSort(masterSort, col.name))}
                        >
                          <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                            {col.name}
                            {getSortArrow(masterSort, col.name)}
                          </Text>
                        </TouchableOpacity>
                        <View style={{ flexDirection: 'row', gap: 4 }}>
                          <TouchableOpacity
                            onPress={() => cycleMasterColumnDataType(col.name)}
                            style={{
                              backgroundColor: 'rgba(255,255,255,0.16)',
                              paddingHorizontal: 5,
                              paddingVertical: 2,
                              borderRadius: 4,
                            }}
                          >
                            <Text style={{ color: '#ffffff', fontSize: Math.max(8, sc.fontXs - 1), fontWeight: '700' }}>
                              {DATA_TYPE_SHORT[col.dataType]}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => handleRemoveMasterColumn(col.name)}
                            style={{
                              backgroundColor: 'rgba(239,68,68,0.3)',
                              paddingHorizontal: 5,
                              paddingVertical: 2,
                              borderRadius: 4,
                            }}
                          >
                            <Text style={{ color: '#fecaca', fontSize: Math.max(8, sc.fontXs - 1), fontWeight: '800' }}>
                              ✕
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                      <TextInput
                        placeholder="Default value..."
                        placeholderTextColor="#94a3b8"
                        keyboardType={col.dataType === 'numeric' ? 'numeric' : 'default'}
                        value={col.defaultValue}
                        onChangeText={(v) =>
                          updateMasterColumnDefault(col.name, v, col.dataType)
                        }
                        style={{
                          backgroundColor: 'rgba(255,255,255,0.12)',
                          color: '#ffffff',
                          borderRadius: 5,
                          paddingHorizontal: 6,
                          paddingVertical: 3,
                          fontSize: sc.fontXs,
                        }}
                      />
                    </View>
                  ))}
                  <Text
                    style={{
                      width: cw(48),
                      color: theme.tableHeaderText,
                      fontWeight: '700',
                      fontSize: sc.fontSm,
                      textAlign: 'center',
                    }}
                  >
                    Del
                  </Text>
                </View>

                {filteredAndSortedMasterItems.map((item) => {
                  const rateKey = `mrate-${item.id}`;
                  return (
                    <View
                      key={item.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        borderBottomWidth: 1,
                        borderColor: theme.border,
                        paddingVertical: sc.rowPadV,
                        paddingHorizontal: 8,
                        backgroundColor: theme.surfaceBg,
                      }}
                    >
                      <View style={{ width: cw(108), paddingRight: 6 }}>
                        <TextInput
                          value={item.itemCode}
                          onChangeText={(v) => updateMasterItem(item.id, 'itemCode', v)}
                          style={[inputStyle(), { fontWeight: '700' }]}
                        />
                      </View>

                      <View style={{ width: cw(120), paddingRight: 6 }}>
                        <TouchableOpacity
                          onPress={() => setAssignPickerItemId(item.id)}
                          style={[inputStyle(), { justifyContent: 'center' }]}
                        >
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: sc.fontSm, color: theme.textPrimary, fontWeight: '600' }}
                          >
                            {item.categoryName} ▾
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <View style={{ width: cw(115), paddingRight: 6 }}>
                        <TouchableOpacity
                          onPress={() => setAssignPickerItemId(item.id)}
                          style={[inputStyle(), { justifyContent: 'center' }]}
                        >
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: sc.fontSm, color: theme.textSecondary, fontWeight: '600' }}
                          >
                            {item.seriesName} ▾
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <View style={{ width: cw(100), paddingRight: 6 }}>
                        <TextInput
                          keyboardType="numeric"
                          showSoftInputOnFocus={!uiSettings.useCustomKeypad}
                          onFocus={() =>
                            focusForKeypad({
                              kind: 'master_rate',
                              itemId: item.id,
                              draftKey: rateKey,
                              label: `Rate • ${item.itemCode}`,
                            })
                          }
                          value={numDrafts[rateKey] ?? String(item.rate)}
                          onChangeText={(v) =>
                            handleNumericDraftChange(rateKey, v, (n) =>
                              updateMasterItem(item.id, 'rate', n)
                            )
                          }
                          onBlur={() => clearNumericDraft(rateKey)}
                          style={inputStyle(isTargetFocused(rateKey))}
                        />
                      </View>
                      {activeMfg.customColumns.map((col) => {
                        const custKey = `mcust-${item.id}-${col.name}`;
                        const isNumCol = col.dataType === 'numeric';
                        return (
                          <View key={col.name} style={{ width: cw(150), paddingRight: 6 }}>
                            <TextInput
                              placeholder={col.defaultValue || col.name}
                              placeholderTextColor={theme.textMuted}
                              keyboardType={isNumCol ? 'numeric' : 'default'}
                              showSoftInputOnFocus={!(isNumCol && uiSettings.useCustomKeypad)}
                              onFocus={() => {
                                if (isNumCol) {
                                  focusForKeypad({
                                    kind: 'master_custom',
                                    itemId: item.id,
                                    col,
                                    label: `${col.name} • ${item.itemCode}`,
                                  });
                                }
                              }}
                              value={item.customFields[col.name] ?? ''}
                              onChangeText={(v) =>
                                updateMasterItemCustomField(item.id, col, v)
                              }
                              style={inputStyle(isNumCol && isTargetFocused(custKey))}
                            />
                          </View>
                        );
                      })}
                      <TouchableOpacity
                        onPress={() => deleteMasterItem(item.id, item.itemCode)}
                        style={{
                          width: cw(48),
                          minHeight: sc.minTap,
                          justifyContent: 'center',
                          alignItems: 'center',
                        }}
                      >
                        <View
                          style={{
                            backgroundColor: theme.dangerBg,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            borderRadius: 6,
                          }}
                        >
                          <Text style={{ color: theme.dangerText, fontWeight: '800', fontSize: sc.fontSm }}>
                            ✕
                          </Text>
                        </View>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </ScrollView>
        ) : (
          /* MODE 2: TWO-PANE BILL BUILDER */
          <View style={{ flex: 1, flexDirection: isLandscape ? 'row' : 'column' }}>
            {/* LEFT/TOP PANE: Quick Reference Products + Compact Minimizable Charges */}
            {showSidebar && (
              <View
                style={{
                  width: isLandscape ? '32%' : '100%',
                  height: isLandscape ? '100%' : '38%',
                  backgroundColor: theme.panelBg,
                  borderRightWidth: isLandscape ? 1 : 0,
                  borderBottomWidth: isLandscape ? 0 : 1,
                  borderColor: theme.border,
                  padding: 8,
                  justifyContent: 'space-between',
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontWeight: '800',
                      color: theme.textPrimary,
                      fontSize: sc.fontSm,
                      marginBottom: 4,
                    }}
                  >
                    {activeMfg.name} — Tap Product to Add
                  </Text>

                  <TextInput
                    placeholder="Search Product ID..."
                    placeholderTextColor={theme.textMuted}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    style={[inputStyle(), { marginBottom: 6 }]}
                  />

                  {/* Product Category Pills */}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 5 }}>
                    <TouchableOpacity
                      onPress={() => handleSelectCategory('ALL')}
                      style={{
                        backgroundColor: selectedCategory === 'ALL' ? theme.accentBg : theme.pillBg,
                        paddingHorizontal: sc.btnPadH,
                        paddingVertical: Math.max(2, sc.btnPadV - 2),
                        borderRadius: 6,
                      }}
                    >
                      <Text
                        style={{
                          color: selectedCategory === 'ALL' ? theme.accentText : theme.pillText,
                          fontSize: sc.fontXs,
                          fontWeight: '700',
                        }}
                      >
                        All Categories
                      </Text>
                    </TouchableOpacity>
                    {activeMfg.categories.map((cat) => {
                      const active = selectedCategory === cat.name;
                      return (
                        <TouchableOpacity
                          key={cat.id}
                          onPress={() => handleSelectCategory(cat.name)}
                          style={{
                            backgroundColor: active ? theme.accentBg : theme.pillBg,
                            paddingHorizontal: sc.btnPadH,
                            paddingVertical: Math.max(2, sc.btnPadV - 2),
                            borderRadius: 6,
                          }}
                        >
                          <Text
                            style={{
                              color: active ? theme.accentText : theme.pillText,
                              fontSize: sc.fontXs,
                              fontWeight: '700',
                            }}
                          >
                            {cat.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Series Pills */}
                  {activeCategoryObj && (
                    <View
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        gap: 4,
                        marginBottom: 6,
                        paddingLeft: 4,
                        borderLeftWidth: 2,
                        borderColor: theme.accentBg,
                      }}
                    >
                      <TouchableOpacity
                        onPress={() => handleSelectSeries('ALL')}
                        style={{
                          backgroundColor:
                            selectedSeries === 'ALL' ? theme.tableHeaderBg : theme.cardBg,
                          paddingHorizontal: Math.max(6, sc.btnPadH - 2),
                          paddingVertical: Math.max(2, sc.btnPadV - 3),
                          borderRadius: 5,
                        }}
                      >
                        <Text
                          style={{
                            color:
                              selectedSeries === 'ALL' ? theme.tableHeaderText : theme.textSecondary,
                            fontSize: Math.max(9, sc.fontXs - 1),
                            fontWeight: '700',
                          }}
                        >
                          All Series
                        </Text>
                      </TouchableOpacity>
                      {availableSeriesForFilter.map((ser) => {
                        const active = selectedSeries === ser;
                        return (
                          <TouchableOpacity
                            key={ser}
                            onPress={() => handleSelectSeries(ser)}
                            style={{
                              backgroundColor: active ? theme.tableHeaderBg : theme.cardBg,
                              paddingHorizontal: Math.max(6, sc.btnPadH - 2),
                              paddingVertical: Math.max(2, sc.btnPadV - 3),
                              borderRadius: 5,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? theme.tableHeaderText : theme.textSecondary,
                                fontSize: Math.max(9, sc.fontXs - 1),
                                fontWeight: '700',
                              }}
                            >
                              {ser}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

                  <FlatList
                    data={filteredAndSortedMasterItems}
                    keyExtractor={(item) => item.id}
                    renderItem={({ item }) => (
                      <TouchableOpacity
                        onPress={() => handleAddItemToOrder(item)}
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          paddingVertical: sc.rowPadV,
                          paddingHorizontal: 10,
                          marginBottom: 5,
                          backgroundColor: theme.surfaceBg,
                          borderColor: theme.border,
                          borderWidth: 1,
                          borderRadius: 7,
                          minHeight: sc.minTap + 2,
                        }}
                      >
                        <View>
                          <Text
                            style={{
                              fontWeight: '800',
                              color: theme.textPrimary,
                              fontSize: sc.fontMd,
                            }}
                          >
                            {item.itemCode}
                          </Text>
                          <Text style={{ fontSize: sc.fontXs, color: theme.textMuted }}>
                            {item.categoryName} • {item.seriesName}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text
                            style={{
                              fontSize: sc.fontSm,
                              fontWeight: '700',
                              color: theme.textSecondary,
                            }}
                          >
                            {formatNum(item.rate)} Rs.
                          </Text>
                          <Text
                            style={{
                              fontSize: sc.fontXs,
                              color: theme.accentBg,
                              fontWeight: '800',
                            }}
                          >
                            + ADD
                          </Text>
                        </View>
                      </TouchableOpacity>
                    )}
                  />
                </View>

                {/* COMPACT & MINIMIZABLE Quick-Add Extra Charges Tray */}
                <View
                  style={{
                    paddingTop: 4,
                    borderTopWidth: 1,
                    borderColor: theme.border,
                    marginTop: 4,
                  }}
                >
                  <TouchableOpacity
                    onPress={() => setIsSidebarChargesMinimized((v) => !v)}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingVertical: 2,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: Math.max(9, sc.fontXs - 1),
                        fontWeight: '800',
                        color: theme.textMuted,
                      }}
                    >
                      Extra Charges / Discounts
                    </Text>
                    <Text
                      style={{
                        fontSize: Math.max(9, sc.fontXs - 1),
                        fontWeight: '800',
                        color: theme.accentBg,
                      }}
                    >
                      {isSidebarChargesMinimized ? '▲ Show' : '▼ Hide'}
                    </Text>
                  </TouchableOpacity>

                  {!isSidebarChargesMinimized && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{ marginTop: 3 }}
                      contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    >
                      {chargeTemplates.map((t) => (
                        <TouchableOpacity
                          key={t.id}
                          onPress={() => handleApplyChargeTemplate(t)}
                          style={{
                            backgroundColor: theme.chargeBg,
                            borderColor: theme.chargeBorder,
                            borderWidth: 1,
                            borderRadius: 6,
                            paddingHorizontal: 7,
                            paddingVertical: 3,
                            justifyContent: 'center',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: Math.max(9, sc.fontXs - 1),
                              fontWeight: '800',
                              color: theme.chargeText,
                            }}
                          >
                            + {t.name} ({OPERATION_SHORT[t.operation]}
                            {t.defaultValue})
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}
                </View>
              </View>
            )}

            {/* RIGHT/BOTTOM PANE: Active Bill for Selected Date */}
            <View style={{ flex: 1, backgroundColor: theme.surfaceBg, padding: 8 }}>
              {/* Bill Header Controls + Green Save & Confirm Button */}
              <View
                style={{
                  backgroundColor:
                    activeRecord?.status === 'open' ? theme.pillBg : theme.panelBg,
                  borderColor:
                    activeRecord?.status === 'closed'
                      ? theme.successBg
                      : activeRecord?.status === 'open'
                      ? theme.textMuted
                      : theme.border,
                  borderWidth: activeRecord ? 1.5 : 1,
                  borderStyle: activeRecord?.status === 'open' ? 'dashed' : 'solid',
                  borderRadius: 8,
                  padding: Math.max(5, sc.rowPadV),
                  marginBottom: 6,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 190, gap: 6 }}>
                    <TouchableOpacity
                      onPress={() => {
                        setCalendarActionMode('VIEW_DATE');
                        setIsCalendarOpen(true);
                      }}
                      style={btnStyle(theme.accentBg)}
                    >
                      <Text style={{ color: theme.accentText, fontSize: sc.fontSm, fontWeight: '800' }}>
                        📅 {selectedDate}
                      </Text>
                    </TouchableOpacity>

                    {activeRecord ? (
                      <TextInput
                        value={activeRecord.title}
                        onChangeText={(v) => updateActiveRecordMeta('title', v)}
                        placeholder="Bill of Supply"
                        placeholderTextColor={theme.textMuted}
                        style={[inputStyle(), { flex: 1, fontWeight: '800' }]}
                      />
                    ) : (
                      <Text
                        style={{
                          fontSize: sc.fontSm,
                          color: theme.textMuted,
                          fontStyle: 'italic',
                          flex: 1,
                        }}
                      >
                        No bill on {selectedDate}
                      </Text>
                    )}
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                    {/* Green Save & Confirm Button (when Open) OR Confirmed Badge (when Closed) */}
                    {activeRecord &&
                      (activeRecord.status === 'open' ? (
                        <TouchableOpacity
                          onPress={() => {
                            setKeypadTarget(null);
                            setRecordStatus(activeRecord.id, 'closed');
                          }}
                          style={btnStyle('#16a34a', '#15803d')}
                        >
                          <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '900' }}>
                            ✓ Save & Confirm
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          onPress={() => setRecordStatus(activeRecord.id, 'open')}
                          style={btnStyle(theme.chargeBg, theme.successBg)}
                        >
                          <Text style={{ color: theme.totalText, fontSize: sc.fontXs, fontWeight: '900' }}>
                            ✓ Closed (Tap to Reopen)
                          </Text>
                        </TouchableOpacity>
                      ))}

                    <TouchableOpacity
                      onPress={() => createNewBillOnDate(activeMfg.id, selectedDate)}
                      style={btnStyle(theme.tableHeaderBg)}
                    >
                      <Text style={{ color: theme.tableHeaderText, fontSize: sc.fontXs, fontWeight: '700' }}>
                        + New Bill
                      </Text>
                    </TouchableOpacity>

                    {activeRecord && (
                      <TouchableOpacity
                        onPress={() => {
                          setCalendarActionMode('DUPLICATE_BILL');
                          setIsCalendarOpen(true);
                        }}
                        style={btnStyle('#0284c7')}
                      >
                        <Text style={{ color: '#ffffff', fontSize: sc.fontXs, fontWeight: '700' }}>
                          📋 Duplicate
                        </Text>
                      </TouchableOpacity>
                    )}

                    {activeRecord && (
                      <TouchableOpacity
                        onPress={deleteActiveRecord}
                        style={btnStyle(theme.dangerBg)}
                      >
                        <Text style={{ color: theme.dangerText, fontSize: sc.fontXs, fontWeight: '800' }}>
                          Delete
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                {/* Day Bills Strip — Clearly Differentiates Open (Grayed-Out) vs Closed (Confirmed) */}
                {dayRecords.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderColor: theme.border }}
                    contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                  >
                    <Text style={{ fontSize: sc.fontXs, fontWeight: '700', color: theme.textMuted }}>
                      Bills on {selectedDate}:
                    </Text>
                    {dayRecords.map((rec, idx) => {
                      const isSelected = rec.id === activeRecord?.id;
                      const isClosed = rec.status === 'closed';
                      return (
                        <TouchableOpacity
                          key={rec.id}
                          onPress={() => {
                            // Leaving the previous bill auto-saves silently in its current open/closed state
                            setKeypadTarget(null);
                            setActiveRecordId(rec.id);
                          }}
                          style={{
                            paddingHorizontal: sc.btnPadH,
                            paddingVertical: Math.max(3, sc.btnPadV - 1),
                            borderRadius: 6,
                            borderWidth: isSelected ? 2 : 1,
                            borderStyle: isClosed ? 'solid' : 'dashed',
                            backgroundColor: isClosed
                              ? isSelected
                                ? theme.successBg
                                : theme.surfaceBg
                              : isSelected
                              ? '#64748b'
                              : theme.pillBg,
                            borderColor: isClosed
                              ? theme.successBg
                              : isSelected
                              ? '#475569'
                              : theme.textMuted,
                            opacity: isClosed || isSelected ? 1 : 0.65,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: sc.fontXs,
                              fontWeight: '800',
                              color: isSelected
                                ? '#ffffff'
                                : isClosed
                                ? theme.totalText
                                : theme.textMuted,
                            }}
                          >
                            {isClosed ? '✓' : '○'} #{idx + 1} {rec.title} ({rec.items.length})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </View>

              {/* Empty Day Prompt or Active Spreadsheet Table */}
              {!activeRecord ? (
                <View
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: theme.panelBg,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: theme.border,
                    padding: 20,
                  }}
                >
                  <Text
                    style={{
                      color: theme.textPrimary,
                      fontWeight: '800',
                      fontSize: sc.fontLg,
                      marginBottom: 6,
                    }}
                  >
                    No Bill for {activeMfg.name} on {selectedDate}
                  </Text>
                  <Text
                    style={{
                      color: theme.textMuted,
                      fontSize: sc.fontSm,
                      textAlign: 'center',
                      marginBottom: 14,
                    }}
                  >
                    Tap any product from the list to begin a bill for {selectedDate}, or create an empty bill below.
                  </Text>
                  <TouchableOpacity
                    onPress={() => createNewBillOnDate(activeMfg.id, selectedDate)}
                    style={btnStyle(theme.accentBg)}
                  >
                    <Text style={{ color: theme.accentText, fontSize: sc.fontSm, fontWeight: '800' }}>
                      + Create Bill for {selectedDate}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
                  <View style={{ minWidth: '100%', flex: 1 }}>
                    {/* Table Header (Product ID | Qty (units) | Rate (Rs.) | Cost (Rs.)) */}
                    <View
                      style={{
                        flexDirection: 'row',
                        backgroundColor: theme.tableHeaderBg,
                        paddingVertical: sc.rowPadV,
                        paddingHorizontal: 8,
                        borderTopLeftRadius: 7,
                        borderTopRightRadius: 7,
                        alignItems: 'center',
                      }}
                    >
                      <TouchableOpacity
                        onPress={() => setOrderSort(cycleSort(orderSort, 'itemCode'))}
                        style={{ width: cw(96) }}
                      >
                        <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                          Product ID{getSortArrow(orderSort, 'itemCode')}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => setOrderSort(cycleSort(orderSort, 'quantity'))}
                        style={{ width: uiSettings.showQtySteppers ? cw(148) : cw(98) }}
                      >
                        <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                          Qty (units){getSortArrow(orderSort, 'quantity')}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => setOrderSort(cycleSort(orderSort, 'rate'))}
                        style={{ width: cw(96) }}
                      >
                        <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                          Rate (Rs.){getSortArrow(orderSort, 'rate')}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => setOrderSort(cycleSort(orderSort, 'cost'))}
                        style={{ width: cw(104) }}
                      >
                        <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                          Cost (Rs.){getSortArrow(orderSort, 'cost')}
                        </Text>
                      </TouchableOpacity>

                      {activeMfg.customColumns.map((col) => (
                        <TouchableOpacity
                          key={col.name}
                          onPress={() => setOrderSort(cycleSort(orderSort, col.name))}
                          style={{ width: cw(130) }}
                        >
                          <Text style={{ color: theme.tableHeaderText, fontWeight: '700', fontSize: sc.fontSm }}>
                            {col.name}
                            {getSortArrow(orderSort, col.name)}
                          </Text>
                          <Text style={{ color: '#94a3b8', fontSize: Math.max(8, sc.fontXs - 1) }}>
                            {DATA_TYPE_SHORT[col.dataType]}
                          </Text>
                        </TouchableOpacity>
                      ))}

                      <Text
                        style={{
                          width: cw(46),
                          color: theme.tableHeaderText,
                          fontWeight: '700',
                          fontSize: sc.fontSm,
                          textAlign: 'center',
                        }}
                      >
                        Del
                      </Text>
                    </View>

                    {/* Line Items */}
                    <FlatList
                      ref={orderListRef}
                      style={{ flex: 1 }}
                      data={sortedOrderItems}
                      keyExtractor={(item) => item.uid}
                      contentContainerStyle={{ paddingBottom: 12 }}
                      renderItem={({ item, index }) => {
                        const rowCost = item.rate * item.quantity;
                        const rateKey = `orate-${item.uid}`;
                        const qtyKey = `oqty-${item.uid}`;
                        return (
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              borderBottomWidth: 1,
                              borderColor: theme.border,
                              paddingVertical: sc.rowPadV,
                              paddingHorizontal: 8,
                              backgroundColor: theme.surfaceBg,
                            }}
                          >
                            <Text
                              style={{
                                width: cw(96),
                                fontWeight: '800',
                                color: theme.textPrimary,
                                fontSize: sc.fontSm,
                              }}
                            >
                              {item.itemCode}
                            </Text>

                            {/* Qty Column */}
                            <View
                              style={{
                                width: uiSettings.showQtySteppers ? cw(148) : cw(98),
                                paddingRight: 6,
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 3,
                              }}
                            >
                              {uiSettings.showQtySteppers && (
                                <TouchableOpacity
                                  onPress={() => stepOrderQuantity(item.uid, item.quantity, -1)}
                                  style={{
                                    backgroundColor: theme.pillBg,
                                    width: Math.max(22, sc.minTap - 4),
                                    height: Math.max(22, sc.minTap - 4),
                                    borderRadius: 6,
                                    justifyContent: 'center',
                                    alignItems: 'center',
                                  }}
                                >
                                  <Text
                                    style={{
                                      color: theme.pillText,
                                      fontSize: sc.fontMd,
                                      fontWeight: '800',
                                    }}
                                  >
                                    −
                                  </Text>
                                </TouchableOpacity>
                              )}

                              <TextInput
                                ref={(el) => {
                                  qtyInputRefs.current[item.uid] = el;
                                  cellRefs.current[`${index}-0`] = el;
                                }}
                                blurOnSubmit={false}
                                onKeyPress={(e) => handleCellKeyPress(e, index, 0)}
                                onSubmitEditing={() => focusCell(index + 1, 0)}
                                keyboardType="numeric"
                                selectTextOnFocus
                                showSoftInputOnFocus={!uiSettings.useCustomKeypad}
                                onFocus={() =>
                                  focusForKeypad({
                                    kind: 'order_qty',
                                    uid: item.uid,
                                    draftKey: qtyKey,
                                    label: `Qty • ${item.itemCode}`,
                                  })
                                }
                                value={numDrafts[qtyKey] ?? String(item.quantity)}
                                onChangeText={(v) =>
                                  handleNumericDraftChange(qtyKey, v, (n) =>
                                    updateOrderNumeric(item.uid, 'quantity', n)
                                  )
                                }
                                onBlur={() => clearNumericDraft(qtyKey)}
                                style={[
                                  inputStyle(isTargetFocused(qtyKey)),
                                  {
                                    flex: 1,
                                    textAlign: 'center',
                                    fontWeight: '800',
                                    borderColor: isTargetFocused(qtyKey)
                                      ? '#f59e0b'
                                      : theme.accentBg,
                                  },
                                ]}
                              />

                              {uiSettings.showQtySteppers && (
                                <TouchableOpacity
                                  onPress={() => stepOrderQuantity(item.uid, item.quantity, 1)}
                                  style={{
                                    backgroundColor: theme.accentBg,
                                    width: Math.max(22, sc.minTap - 4),
                                    height: Math.max(22, sc.minTap - 4),
                                    borderRadius: 6,
                                    justifyContent: 'center',
                                    alignItems: 'center',
                                  }}
                                >
                                  <Text
                                    style={{
                                      color: theme.accentText,
                                      fontSize: sc.fontMd,
                                      fontWeight: '800',
                                    }}
                                  >
                                    +
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>

                            {/* Rate Column */}
                            <View style={{ width: cw(96), paddingRight: 6 }}>
                              <TextInput
                                ref={(el) => {
                                  cellRefs.current[`${index}-1`] = el;
                                }}
                                blurOnSubmit={false}
                                onKeyPress={(e) => handleCellKeyPress(e, index, 1)}
                                onSubmitEditing={() => focusCell(index + 1, 1)}
                                keyboardType="numeric"
                                showSoftInputOnFocus={!uiSettings.useCustomKeypad}
                                onFocus={() =>
                                  focusForKeypad({
                                    kind: 'order_rate',
                                    uid: item.uid,
                                    draftKey: rateKey,
                                    label: `Rate • ${item.itemCode}`,
                                  })
                                }
                                value={numDrafts[rateKey] ?? String(item.rate)}
                                onChangeText={(v) =>
                                  handleNumericDraftChange(rateKey, v, (n) =>
                                    updateOrderNumeric(item.uid, 'rate', n)
                                  )
                                }
                                onBlur={() => clearNumericDraft(rateKey)}
                                style={inputStyle(isTargetFocused(rateKey))}
                              />
                            </View>

                            <Text
                              style={{
                                width: cw(104),
                                fontWeight: '700',
                                color: theme.textPrimary,
                                fontSize: sc.fontMd,
                              }}
                            >
                              {formatNum(rowCost)}
                            </Text>

                            {activeMfg.customColumns.map((col, colIndex) => {
                              const custKey = `ocust-${item.uid}-${col.name}`;
                              const isNumCol = col.dataType === 'numeric';
                              return (
                                <View key={col.name} style={{ width: cw(130), paddingRight: 6 }}>
                                  <TextInput
                                    ref={(el) => {
                                      cellRefs.current[`${index}-${2 + colIndex}`] = el;
                                    }}
                                    blurOnSubmit={false}
                                    onKeyPress={(e) => handleCellKeyPress(e, index, 2 + colIndex)}
                                    onSubmitEditing={() => focusCell(index + 1, 2 + colIndex)}
                                    placeholder={col.defaultValue || col.name}
                                    placeholderTextColor={theme.textMuted}
                                    keyboardType={isNumCol ? 'numeric' : 'default'}
                                    showSoftInputOnFocus={!(isNumCol && uiSettings.useCustomKeypad)}
                                    onFocus={() => {
                                      if (isNumCol) {
                                        focusForKeypad({
                                          kind: 'order_custom',
                                          uid: item.uid,
                                          col,
                                          label: `${col.name} • ${item.itemCode}`,
                                        });
                                      }
                                    }}
                                    value={item.customFields[col.name] ?? ''}
                                    onChangeText={(v) => updateOrderCustomField(item.uid, col, v)}
                                    style={inputStyle(isNumCol && isTargetFocused(custKey))}
                                  />
                                </View>
                              );
                            })}

                            <TouchableOpacity
                              onPress={() => removeOrderRow(item.uid, item.itemCode)}
                              style={{
                                width: cw(46),
                                minHeight: sc.minTap,
                                justifyContent: 'center',
                                alignItems: 'center',
                              }}
                            >
                              <View
                                style={{
                                  backgroundColor: theme.dangerBg,
                                  paddingHorizontal: 8,
                                  paddingVertical: 4,
                                  borderRadius: 6,
                                }}
                              >
                                <Text
                                  style={{
                                    color: theme.dangerText,
                                    fontWeight: '800',
                                    fontSize: sc.fontSm,
                                  }}
                                >
                                  ✕
                                </Text>
                              </View>
                            </TouchableOpacity>
                          </View>
                        );
                      }}
                    />

                    {/* COLLAPSIBLE SUMMARY & COMPACT STATIC CHARGES FOOTER */}
                    <View
                      style={{
                        backgroundColor: theme.panelBg,
                        borderTopWidth: 2,
                        borderColor: theme.border,
                      }}
                    >
                      <TouchableOpacity
                        onPress={() => setIsSummaryCollapsed(!isSummaryCollapsed)}
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          paddingHorizontal: 10,
                          paddingVertical: Math.max(4, sc.rowPadV - 1),
                          backgroundColor: theme.cardBg,
                          borderBottomWidth: isSummaryCollapsed ? 0 : 1,
                          borderColor: theme.border,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: sc.fontXs,
                            fontWeight: '800',
                            color: theme.textSecondary,
                          }}
                        >
                          {isSummaryCollapsed
                            ? `▲ Show Totals & Charges (${chargeBreakdown.length})`
                            : '▼ Hide Totals & Charges'}
                        </Text>
                        {isSummaryCollapsed && (
                          <Text
                            style={{
                              fontSize: sc.fontSm,
                              fontWeight: '800',
                              color: theme.totalText,
                            }}
                          >
                            Qty: {formatNum(totalQty)} • Total: {formatNum(grandTotal)} Rs.
                          </Text>
                        )}
                      </TouchableOpacity>

                      {!isSummaryCollapsed && (
                        <ScrollView
                          style={{ maxHeight: Math.max(110, Math.round(height * 0.3)) }}
                        >
                          <View style={{ paddingHorizontal: 8, paddingVertical: 3 }}>
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                paddingVertical: 3,
                                borderBottomWidth: 1,
                                borderColor: theme.border,
                              }}
                            >
                              <Text
                                style={{
                                  width: cw(96),
                                  fontWeight: '700',
                                  color: theme.textSecondary,
                                  fontSize: sc.fontSm,
                                }}
                              >
                                Subtotal
                              </Text>
                              <Text
                                style={{
                                  width: uiSettings.showQtySteppers ? cw(148) : cw(98),
                                  fontWeight: '700',
                                  color: theme.textPrimary,
                                  fontSize: sc.fontSm,
                                }}
                              >
                                {formatNum(totalQty)}
                              </Text>
                              <Text style={{ width: cw(96), color: theme.textMuted, fontSize: sc.fontSm }}>
                                —
                              </Text>
                              <Text
                                style={{
                                  width: cw(104),
                                  fontWeight: '800',
                                  color: theme.textPrimary,
                                  fontSize: sc.fontMd,
                                }}
                              >
                                {formatNum(subtotal)}
                              </Text>
                            </View>

                            {chargeBreakdown.map(({ charge, computedAmount }) => {
                              const chgKey = `chg-${charge.uid}`;
                              return (
                                <View
                                  key={charge.uid}
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    paddingVertical: 2,
                                    borderBottomWidth: 1,
                                    borderColor: theme.chargeBorder,
                                    backgroundColor: theme.chargeBg,
                                  }}
                                >
                                  <Text
                                    numberOfLines={1}
                                    style={{
                                      width: cw(96),
                                      fontWeight: '800',
                                      color: theme.chargeText,
                                      fontSize: Math.max(10, sc.fontXs),
                                    }}
                                  >
                                    {charge.name}
                                  </Text>
                                  <Text
                                    style={{
                                      width: uiSettings.showQtySteppers ? cw(148) : cw(98),
                                      fontSize: Math.max(9, sc.fontXs - 1),
                                      color: theme.textMuted,
                                    }}
                                  >
                                    on subtotal
                                  </Text>
                                  <View
                                    style={{
                                      width: cw(96),
                                      paddingRight: 6,
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 3,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: Math.max(9, sc.fontXs - 1),
                                        fontWeight: '800',
                                        color: theme.chargeText,
                                      }}
                                    >
                                      {OPERATION_SHORT[charge.operation]}
                                    </Text>
                                    <TextInput
                                      keyboardType="numeric"
                                      showSoftInputOnFocus={!uiSettings.useCustomKeypad}
                                      onFocus={() =>
                                        focusForKeypad({
                                          kind: 'charge_val',
                                          uid: charge.uid,
                                          draftKey: chgKey,
                                          label: charge.name,
                                        })
                                      }
                                      value={numDrafts[chgKey] ?? String(charge.value)}
                                      onChangeText={(v) =>
                                        handleNumericDraftChange(chgKey, v, (n) =>
                                          updateAppliedChargeValue(charge.uid, n)
                                        )
                                      }
                                      onBlur={() => clearNumericDraft(chgKey)}
                                      style={{
                                        backgroundColor: theme.inputBg,
                                        borderColor: isTargetFocused(chgKey)
                                          ? '#f59e0b'
                                          : theme.chargeBorder,
                                        borderWidth: isTargetFocused(chgKey) ? 2 : 1,
                                        borderRadius: 5,
                                        paddingVertical: 1,
                                        paddingHorizontal: 5,
                                        fontSize: Math.max(10, sc.fontXs),
                                        color: theme.textPrimary,
                                        width: 48,
                                        fontWeight: '800',
                                      }}
                                    />
                                  </View>
                                  <Text
                                    style={{
                                      width: cw(104),
                                      fontWeight: '800',
                                      fontSize: Math.max(10, sc.fontSm - 1),
                                      color: computedAmount < 0 ? theme.dangerText : theme.chargeText,
                                    }}
                                  >
                                    {computedAmount >= 0
                                      ? `+ ${formatNum(computedAmount)}`
                                      : `- ${formatNum(Math.abs(computedAmount))}`}
                                  </Text>
                                  <TouchableOpacity
                                    onPress={() => removeAppliedCharge(charge.uid)}
                                    style={{
                                      width: cw(46),
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      paddingVertical: 2,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        color: theme.dangerText,
                                        fontWeight: '800',
                                        fontSize: Math.max(10, sc.fontXs),
                                      }}
                                    >
                                      ✕
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              );
                            })}

                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                paddingTop: 5,
                                paddingBottom: 3,
                              }}
                            >
                              <Text
                                style={{
                                  width: cw(96),
                                  fontWeight: '900',
                                  color: theme.textPrimary,
                                  fontSize: sc.fontLg,
                                }}
                              >
                                Total
                              </Text>
                              <Text
                                style={{
                                  width: uiSettings.showQtySteppers ? cw(148) : cw(98),
                                  fontWeight: '800',
                                  color: theme.textPrimary,
                                  fontSize: sc.fontMd,
                                }}
                              >
                                {formatNum(totalQty)}
                              </Text>
                              <Text style={{ width: cw(96), color: theme.textMuted, fontSize: sc.fontSm }}>
                                —
                              </Text>
                              <Text
                                style={{
                                  width: cw(104),
                                  fontWeight: '900',
                                  color: theme.totalText,
                                  fontSize: sc.fontLg,
                                }}
                              >
                                {formatNum(grandTotal)}
                              </Text>
                            </View>
                          </View>
                        </ScrollView>
                      )}
                    </View>
                  </View>
                </ScrollView>
              )}
            </View>
          </View>
        )}

        {/* DOCKABLE & LOCKABLE CUSTOM NUMERIC KEYPAD */}
        <NumericKeypad
          visible={isKeypadVisible && viewMode !== 'CALENDAR_OVERVIEW'}
          onToggleVisible={() => setIsKeypadVisible((v) => !v)}
          locked={uiSettings.keypadLocked}
          onToggleLock={() =>
            setUiSettings((p) => ({ ...p, keypadLocked: !p.keypadLocked }))
          }
          useCustomKeypad={uiSettings.useCustomKeypad}
          onToggleMode={() =>
            setUiSettings((p) => ({ ...p, useCustomKeypad: !p.useCustomKeypad }))
          }
          dock={uiSettings.keypadDock}
          onToggleDock={() =>
            setUiSettings((p) => ({
              ...p,
              keypadDock: p.keypadDock === 'right' ? 'left' : 'right',
            }))
          }
          activeLabel={keypadTarget?.label || null}
          onKeyPress={handleKeypadPress}
          theme={theme}
          scalePercent={uiSettings.keypadScalePercent}
        />
      </View>
      
      {/* RENAME / CLONE MODAL */}
      <Modal
        visible={!!renameTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.65)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <View
            style={{
              backgroundColor: theme.surfaceBg,
              borderColor: theme.border,
              borderWidth: 1,
              borderRadius: 12,
              padding: 16,
              width: 360,
              maxWidth: '100%',
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.textPrimary, marginBottom: 10 }}>
              {renameTarget?.kind === 'clone_mfg'
                ? `Clone "${renameTarget.currentName}" As:`
                : `Rename "${renameTarget?.currentName}"`}
            </Text>
            <TextInput
              autoFocus
              value={renameInputVal}
              onChangeText={setRenameInputVal}
              onSubmitEditing={handleConfirmRenameOrClone}
              style={[inputStyle(), { marginBottom: 12 }]}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
              <TouchableOpacity
                onPress={() => setRenameTarget(null)}
                style={btnStyle(theme.pillBg)}
              >
                <Text style={{ color: theme.pillText, fontWeight: '700', fontSize: 13 }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmRenameOrClone}
                style={btnStyle(theme.accentBg)}
              >
                <Text style={{ color: theme.accentText, fontWeight: '800', fontSize: 13 }}>
                  {renameTarget?.kind === 'clone_mfg' ? 'Clone Data' : 'Save Name'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 5-SECOND DELETE MANUFACTURER CONFIRMATION MODAL */}
      <Modal
        visible={isDeleteMfgOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsDeleteMfgOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.7)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <View
            style={{
              backgroundColor: theme.surfaceBg,
              borderColor: theme.dangerText,
              borderWidth: 2,
              borderRadius: 14,
              padding: 18,
              width: 380,
              maxWidth: '100%',
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: '900', color: theme.dangerText, marginBottom: 8 }}>
              ⚠ Delete Manufacturer?
            </Text>
            <Text style={{ fontSize: 13, color: theme.textPrimary, marginBottom: 14, lineHeight: 19 }}>
              You are about to permanently delete{' '}
              <Text style={{ fontWeight: '900' }}>{activeMfg.name}</Text>, including all of its
              categories, series, products, and saved bills. This cannot be undone.
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setIsDeleteMfgOpen(false)}
                style={{
                  backgroundColor: theme.pillBg,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: theme.pillText, fontWeight: '800', fontSize: 13 }}>
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={deleteMfgCountdown > 0}
                onPress={handleConfirmDeleteManufacturer}
                style={{
                  backgroundColor: deleteMfgCountdown > 0 ? theme.pillBg : '#dc2626',
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 8,
                  opacity: deleteMfgCountdown > 0 ? 0.65 : 1,
                }}
              >
                <Text
                  style={{
                    color: deleteMfgCountdown > 0 ? theme.textMuted : '#ffffff',
                    fontWeight: '800',
                    fontSize: 13,
                  }}
                >
                  {deleteMfgCountdown > 0
                    ? `Wait ${deleteMfgCountdown}s...`
                    : 'Confirm Delete'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ASSIGN CATEGORY & SERIES MODAL */}
      <Modal
        visible={!!assignPickerItem}
        transparent
        animationType="fade"
        onRequestClose={() => setAssignPickerItemId(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.65)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <View
            style={{
              backgroundColor: theme.surfaceBg,
              borderColor: theme.border,
              borderWidth: 1,
              borderRadius: 14,
              padding: 16,
              width: 400,
              maxWidth: '100%',
              maxHeight: '85%',
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.textPrimary, marginBottom: 10 }}>
              Assign Category & Series ({assignPickerItem?.itemCode})
            </Text>

            <ScrollView>
              {activeMfg.categories.map((cat) => (
                <View
                  key={cat.id}
                  style={{
                    marginBottom: 10,
                    padding: 10,
                    borderRadius: 8,
                    backgroundColor: theme.panelBg,
                    borderWidth: 1,
                    borderColor: theme.border,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '800', color: theme.textPrimary, marginBottom: 6 }}>
                    {cat.name}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {cat.series.map((ser) => {
                      const isCurrent =
                        assignPickerItem?.categoryName === cat.name &&
                        assignPickerItem?.seriesName === ser;
                      return (
                        <TouchableOpacity
                          key={ser}
                          onPress={() =>
                            assignPickerItem &&
                            assignMasterItemHierarchy(assignPickerItem.id, cat.name, ser)
                          }
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 6,
                            borderWidth: 1,
                            backgroundColor: isCurrent ? theme.accentBg : theme.surfaceBg,
                            borderColor: isCurrent ? theme.accentBg : theme.border,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: isCurrent ? theme.accentText : theme.textPrimary,
                            }}
                          >
                            {isCurrent ? '✓ ' : ''}
                            {ser}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={{ alignItems: 'flex-end', marginTop: 8 }}>
              <TouchableOpacity
                onPress={() => setAssignPickerItemId(null)}
                style={{
                  backgroundColor: theme.pillBg,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: theme.pillText, fontWeight: '700', fontSize: 13 }}>
                  Close
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* SETTINGS MODAL */}
      <Modal
        visible={isSettingsOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsSettingsOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.65)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <View
            style={{
              backgroundColor: theme.surfaceBg,
              borderColor: theme.border,
              borderWidth: 1,
              borderRadius: 14,
              padding: 16,
              width: 480,
              maxWidth: '100%',
              maxHeight: '92%',
            }}
          >
            <Text
              style={{
                fontSize: 17,
                fontWeight: '800',
                color: theme.textPrimary,
                marginBottom: 12,
              }}
            >
              ⚙ Display, Scale & Keypad Settings
            </Text>

            <ScrollView>
              <View
                style={{
                  backgroundColor: theme.panelBg,
                  borderColor: theme.border,
                  borderWidth: 1,
                  borderRadius: 10,
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '800',
                    color: theme.textSecondary,
                    marginBottom: 6,
                  }}
                >
                  1. UI Element Size (50% to 350%)
                </Text>
                <ScaleSlider
                  value={uiSettings.uiScalePercent}
                  min={50}
                  max={350}
                  step={5}
                  onChange={(nextVal) =>
                    setUiSettings((p) => ({ ...p, uiScalePercent: nextVal }))
                  }
                  theme={theme}
                />
              </View>

              <View
                style={{
                  backgroundColor: theme.panelBg,
                  borderColor: theme.border,
                  borderWidth: 1,
                  borderRadius: 10,
                  padding: 12,
                  marginBottom: 14,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '800',
                    color: theme.textSecondary,
                    marginBottom: 6,
                  }}
                >
                  2. Calculator / Keypad Size (50% to 250%)
                </Text>
                <ScaleSlider
                  value={uiSettings.keypadScalePercent}
                  min={50}
                  max={250}
                  step={5}
                  presets={[60, 75, 90, 100, 125, 150, 200, 250]}
                  rangeLabels={['50% (Small)', '100% (Standard)', '250% (Large)']}
                  onChange={(nextVal) =>
                    setUiSettings((p) => ({ ...p, keypadScalePercent: nextVal }))
                  }
                  theme={theme}
                />
              </View>

              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '800',
                  color: theme.textSecondary,
                  marginBottom: 8,
                }}
              >
                3. Color Theme
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                {(Object.keys(THEMES) as ThemeId[]).map((tid) => {
                  const pal = THEMES[tid];
                  const active = uiSettings.themeId === tid;
                  return (
                    <TouchableOpacity
                      key={tid}
                      onPress={() => setUiSettings((p) => ({ ...p, themeId: tid }))}
                      style={{
                        width: '48%',
                        padding: 10,
                        borderRadius: 10,
                        borderWidth: 2,
                        backgroundColor: pal.surfaceBg,
                        borderColor: active ? pal.accentBg : pal.border,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <View
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 10,
                          backgroundColor: pal.navBg,
                          borderWidth: 2,
                          borderColor: pal.accentBg,
                        }}
                      />
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '800',
                          color: pal.textPrimary,
                          flex: 1,
                        }}
                      >
                        {pal.label}
                      </Text>
                      {active && (
                        <Text style={{ color: pal.accentBg, fontWeight: '900' }}>✓</Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '800',
                  color: theme.textSecondary,
                  marginBottom: 8,
                }}
              >
                4. Keypad & Tablet Controls
              </Text>

              {[
                {
                  title: 'Use Built-In Numeric Keypad',
                  desc: 'Prevents Android keyboard from hiding your bill when typing numbers',
                  value: uiSettings.useCustomKeypad,
                  toggle: () =>
                    setUiSettings((p) => ({ ...p, useCustomKeypad: !p.useCustomKeypad })),
                },
                {
                  title: 'Lock Keypad Position',
                  desc: 'Turn OFF to drag the keypad freely or switch left/right dock',
                  value: uiSettings.keypadLocked,
                  toggle: () =>
                    setUiSettings((p) => ({ ...p, keypadLocked: !p.keypadLocked })),
                },
                {
                  title: 'Show Quick − / + Quantity Buttons',
                  desc: 'Tap to bump quantities without opening any keypad',
                  value: uiSettings.showQtySteppers,
                  toggle: () =>
                    setUiSettings((p) => ({ ...p, showQtySteppers: !p.showQtySteppers })),
                },
                {
                  title: 'Include Additional Charges in GST / %',
                  desc: 'Applies GST & % charges on Subtotal + Freight/Delivery instead of Subtotal only',
                  value: uiSettings.gstOnAdditionalCharges,
                  toggle: () =>
                    setUiSettings((p) => ({
                      ...p,
                      gstOnAdditionalCharges: !p.gstOnAdditionalCharges,
                    })),
                },
                {
                  title: 'Confirm Before Deleting',
                  desc: 'Prevents accidental taps on delete buttons',
                  value: uiSettings.confirmDeletes,
                  toggle: () =>
                    setUiSettings((p) => ({ ...p, confirmDeletes: !p.confirmDeletes })),
                },
              ].map((item) => (
                <TouchableOpacity
                  key={item.title}
                  onPress={item.toggle}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: 10,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: theme.border,
                    backgroundColor: theme.panelBg,
                    marginBottom: 8,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: theme.textPrimary }}>
                      {item.title}
                    </Text>
                    <Text style={{ fontSize: 11, color: theme.textMuted }}>{item.desc}</Text>
                  </View>
                  <View
                    style={{
                      backgroundColor: item.value ? theme.successBg : theme.pillBg,
                      paddingHorizontal: 12,
                      paddingVertical: 5,
                      borderRadius: 18,
                    }}
                  >
                    <Text
                      style={{
                        color: item.value ? '#ffffff' : theme.pillText,
                        fontWeight: '800',
                        fontSize: 11,
                      }}
                    >
                      {item.value ? 'ON' : 'OFF'}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'flex-end',
                marginTop: 10,
                paddingTop: 10,
                borderTopWidth: 1,
                borderColor: theme.border,
              }}
            >
              <TouchableOpacity
                onPress={() => setIsSettingsOpen(false)}
                style={{
                  backgroundColor: theme.accentBg,
                  paddingVertical: 10,
                  paddingHorizontal: 20,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: theme.accentText, fontSize: 14, fontWeight: '800' }}>
                  Done
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* QUICK DATE PICKER / MOVE BILL MODAL */}
      <Modal
        visible={isCalendarOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCalendarOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.65)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <View
            style={{
              backgroundColor: theme.surfaceBg,
              borderColor: theme.border,
              borderWidth: 1,
              borderRadius: 14,
              padding: 16,
              width: 350,
              maxWidth: '100%',
            }}
          >
            {activeRecord && (
              <View
                style={{
                  flexDirection: 'row',
                  backgroundColor: theme.panelBg,
                  padding: 4,
                  borderRadius: 8,
                  marginBottom: 10,
                }}
              >
                <TouchableOpacity
                  onPress={() => setCalendarActionMode('VIEW_DATE')}
                  style={{
                    flex: 1,
                    paddingVertical: 7,
                    borderRadius: 6,
                    alignItems: 'center',
                    backgroundColor:
                      calendarActionMode === 'VIEW_DATE' ? theme.accentBg : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color:
                        calendarActionMode === 'VIEW_DATE'
                          ? theme.accentText
                          : theme.textSecondary,
                    }}
                  >
                    Switch / New Date
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setCalendarActionMode('MOVE_BILL')}
                  style={{
                    flex: 1,
                    paddingVertical: 7,
                    borderRadius: 6,
                    alignItems: 'center',
                    backgroundColor:
                      calendarActionMode === 'MOVE_BILL' ? '#d97706' : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color:
                        calendarActionMode === 'MOVE_BILL' ? '#ffffff' : theme.textSecondary,
                    }}
                  >
                    Move This Bill
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <TouchableOpacity
                onPress={() => setCalendarMonthOffset((p) => p - 1)}
                style={{
                  backgroundColor: theme.pillBg,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 6,
                }}
              >
                <Text style={{ color: theme.pillText, fontWeight: '800' }}>◀</Text>
              </TouchableOpacity>
              <Text style={{ fontWeight: '800', fontSize: 14, color: theme.textPrimary }}>
                {calendarData.monthName}
              </Text>
              <TouchableOpacity
                onPress={() => setCalendarMonthOffset((p) => p + 1)}
                style={{
                  backgroundColor: theme.pillBg,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 6,
                }}
              >
                <Text style={{ color: theme.pillText, fontWeight: '800' }}>▶</Text>
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {calendarData.days.map((isoDate) => {
                const dayNum = isoDate.split('-')[2];
                const isSelected = selectedDate === isoDate;
                const stats = mfgDateStats[isoDate];
                const onlyOpen = !!stats && stats.openCount > 0 && stats.closedCount === 0;
                const hasClosed = !!stats && stats.closedCount > 0;

                return (
                  <TouchableOpacity
                    key={isoDate}
                    onPress={() => {
                      if (calendarActionMode === 'DUPLICATE_BILL' && activeRecord) {
                        duplicateActiveBillToDate(isoDate);
                      } else if (calendarActionMode === 'MOVE_BILL' && activeRecord) {
                        updateActiveRecordMeta('date', isoDate);
                        setSelectedDate(isoDate);
                      } else {
                        setSelectedDate(isoDate);
                        setActiveRecordId(null);
                      }
                      setIsCalendarOpen(false);
                    }}
                    style={{
                      width: '13.5%',
                      aspectRatio: 1,
                      margin: '0.35%',
                      borderRadius: 7,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: 1,
                      borderStyle: onlyOpen ? 'dashed' : 'solid',
                      backgroundColor: isSelected
                        ? theme.accentBg
                        : hasClosed
                        ? theme.chargeBg
                        : onlyOpen
                        ? theme.pillBg
                        : theme.panelBg,
                      borderColor: isSelected
                        ? theme.accentBg
                        : hasClosed
                        ? theme.successBg
                        : onlyOpen
                        ? theme.textMuted
                        : theme.border,
                      opacity: onlyOpen && !isSelected ? 0.72 : 1,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '800',
                        color: isSelected
                          ? theme.accentText
                          : hasClosed
                          ? theme.totalText
                          : onlyOpen
                          ? theme.textMuted
                          : theme.textPrimary,
                      }}
                    >
                      {dayNum}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                marginTop: 12,
                paddingTop: 10,
                borderTopWidth: 1,
                borderColor: theme.border,
              }}
            >
              <TouchableOpacity
                onPress={() => {
                  const today = getTodayISO();
                  if (calendarActionMode === 'MOVE_BILL' && activeRecord) {
                    updateActiveRecordMeta('date', today);
                  }
                  setSelectedDate(today);
                  setActiveRecordId(null);
                  setCalendarMonthOffset(0);
                  setIsCalendarOpen(false);
                }}
                style={{
                  backgroundColor: theme.pillBg,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 7,
                }}
              >
                <Text style={{ color: theme.pillText, fontSize: 12, fontWeight: '700' }}>
                  Jump to Today
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setIsCalendarOpen(false)}
                style={{
                  backgroundColor: theme.tableHeaderBg,
                  paddingHorizontal: 16,
                  paddingVertical: 8,
                  borderRadius: 7,
                }}
              >
                <Text style={{ color: theme.tableHeaderText, fontSize: 12, fontWeight: '700' }}>
                  Close
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* EXPORT MODAL */}
      <Modal
        visible={isExportOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsExportOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.65)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <View
            style={{
              backgroundColor: theme.surfaceBg,
              borderColor: theme.border,
              borderWidth: 1,
              borderRadius: 14,
              padding: 16,
              width: 480,
              maxWidth: '100%',
              maxHeight: '90%',
            }}
          >
            <Text
              style={{
                fontWeight: '800',
                fontSize: 16,
                color: theme.textPrimary,
                marginBottom: 12,
              }}
            >
              Export Bills to CSV (Excel)
            </Text>

            <ScrollView>
              <View style={{ marginBottom: 14 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '800', color: theme.textSecondary }}>
                    1. Select Manufacturers:
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <TouchableOpacity
                      onPress={() => setExportMfgIds(sortedCatalogs.map((c) => c.id))}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: theme.accentBg }}>
                        Select All
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setExportMfgIds([])}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: theme.dangerText }}>
                        Clear
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {sortedCatalogs.map((mfg) => {
                    const checked = exportMfgIds.includes(mfg.id);
                    return (
                      <TouchableOpacity
                        key={mfg.id}
                        onPress={() =>
                          setExportMfgIds((prev) =>
                            checked ? prev.filter((id) => id !== mfg.id) : [...prev, mfg.id]
                          )
                        }
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: 7,
                          borderWidth: 1,
                          backgroundColor: checked ? theme.accentBg : theme.pillBg,
                          borderColor: checked ? theme.accentBg : theme.border,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: checked ? theme.accentText : theme.pillText,
                          }}
                        >
                          {checked ? '✓ ' : ''}
                          {mfg.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View
                style={{
                  marginBottom: 14,
                  paddingTop: 12,
                  borderTopWidth: 1,
                  borderColor: theme.border,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '800',
                    color: theme.textSecondary,
                    marginBottom: 8,
                  }}
                >
                  2. Date Filter:
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  <TouchableOpacity
                    onPress={() => setExportDateMode('ALL')}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 7,
                      backgroundColor: exportDateMode === 'ALL' ? theme.accentBg : theme.pillBg,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: exportDateMode === 'ALL' ? theme.accentText : theme.pillText,
                      }}
                    >
                      All Dates
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setExportDateMode('RANGE')}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 7,
                      backgroundColor: exportDateMode === 'RANGE' ? theme.accentBg : theme.pillBg,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: exportDateMode === 'RANGE' ? theme.accentText : theme.pillText,
                      }}
                    >
                      Date Range (From – To)
                    </Text>
                  </TouchableOpacity>
                </View>

                {exportDateMode === 'RANGE' && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted, marginBottom: 4 }}>
                        From (YYYY-MM-DD)
                      </Text>
                      <TextInput
                        value={exportFromDate}
                        onChangeText={setExportFromDate}
                        placeholder="2026-11-01"
                        placeholderTextColor={theme.textMuted}
                        style={inputStyle()}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted, marginBottom: 4 }}>
                        To (YYYY-MM-DD)
                      </Text>
                      <TextInput
                        value={exportToDate}
                        onChangeText={setExportToDate}
                        placeholder="2026-11-30"
                        placeholderTextColor={theme.textMuted}
                        style={inputStyle()}
                      />
                    </View>
                  </View>
                )}
              </View>

              <View
                style={{
                  marginBottom: 10,
                  paddingTop: 12,
                  borderTopWidth: 1,
                  borderColor: theme.border,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '800', color: theme.textSecondary }}>
                    3. Include or Skip Specific Days:
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <TouchableOpacity onPress={() => setExportSkippedDates([])}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: theme.accentBg }}>
                        Include All
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setExportSkippedDates([...availableExportDates])}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: theme.dangerText }}>
                        Skip All
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {availableExportDates.length === 0 ? (
                  <Text style={{ fontSize: 12, color: theme.textMuted, fontStyle: 'italic' }}>
                    No bills found for the chosen manufacturers & dates.
                  </Text>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {availableExportDates.map((d) => {
                      const isSkipped = exportSkippedDates.includes(d);
                      const billCount = orderRecords.filter(
                        (r) => exportMfgIds.includes(r.primaryMfgId) && r.date === d
                      ).length;
                      return (
                        <TouchableOpacity
                          key={d}
                          onPress={() =>
                            setExportSkippedDates((prev) =>
                              isSkipped ? prev.filter((x) => x !== d) : [...prev, d]
                            )
                          }
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 7,
                            borderWidth: 1,
                            backgroundColor: !isSkipped ? theme.chargeBg : theme.panelBg,
                            borderColor: !isSkipped ? theme.successBg : theme.border,
                            opacity: isSkipped ? 0.55 : 1,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '800',
                              color: !isSkipped ? theme.totalText : theme.textMuted,
                              textDecorationLine: isSkipped ? 'line-through' : 'none',
                            }}
                          >
                            {!isSkipped ? '✓ ' : '✕ '}
                            {d} ({billCount})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            </ScrollView>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: 12,
                marginTop: 8,
                borderTopWidth: 1,
                borderColor: theme.border,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '800', color: theme.textSecondary }}>
                Matching Bills: {recordsToExport.length}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  onPress={() => setIsExportOpen(false)}
                  style={{
                    backgroundColor: theme.pillBg,
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    borderRadius: 8,
                  }}
                >
                  <Text style={{ color: theme.pillText, fontSize: 13, fontWeight: '700' }}>
                    Cancel
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleRunExportCSV}
                  style={{
                    backgroundColor: theme.successBg,
                    paddingHorizontal: 16,
                    paddingVertical: 9,
                    borderRadius: 8,
                  }}
                >
                  <Text style={{ color: '#ffffff', fontSize: 13, fontWeight: '800' }}>
                    ⬇ Download CSV
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}