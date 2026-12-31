// Kit de componentes (src/kernel/ui). Contrato y props en web-app/KIT.md; patrones completos en ./templates.
export {
  IconCheckCircle,
  IconChevronRight,
  IconEdit,
  IconKey,
  IconLogOut,
  IconPlay,
  IconCopy,
  IconPower,
  IconRefreshCw,
  IconRotateCcw,
  IconShield,
  IconShieldOff,
  IconTrash,
  IconInbox,
  IconUserPlus,
  IconXCircle,
} from './actionIcons'
export { BrandLockup, BrandMark } from './Brand'
export { ReportMenuButton } from './ReportMenuButton'
export type { ReportMenuButtonProps, ReportMenuItem } from './ReportMenuButton'
export type { BrandLockupProps, BrandMarkProps } from './Brand'
export { BRAND_SYMBOL_SRC, brandLockupSrc } from './brandAssets'
export { ClientPicker, ClientPickerInput } from './ClientPicker'
export type { ClientOption, ClientPickerInputProps, ClientPickerProps } from './ClientPicker'
export { ClientSearchSelect } from './ClientSearchSelect'
export type { ClientFilterItem, ClientSearchSelectProps } from './ClientSearchSelect'
export { CategoryProductPicker } from './CategoryProductPicker'
export type { CategoryOption, CategoryProductPickerProps, ProductSearchOption } from './CategoryProductPicker'
export { categoryLabel, categoryProductTotals, categoryTree, filterCategoryTree, isCategoryProductValue, sameCategoryProduct } from './categoryTree'
export type { CategoryNode, CategoryProductValue, CategoryTreeRow } from './categoryTree'
export { ComboSelect, ComboSelectInput } from './ComboSelect'
export type { ComboSelectInputProps, ComboSelectProps } from './ComboSelect'
export { exactComboMatch } from './comboMatch'
export type { ComboOption } from './comboMatch'
export { CommandPalette } from './CommandPalette'
export type { CommandPaletteProps } from './CommandPalette'
export {
  closeCommandPalette,
  filterCommands,
  groupCommands,
  isCommandPaletteOpen,
  openCommandPalette,
  useCommandPaletteOpen,
  useCommandPaletteShortcut,
} from './commandPaletteStore'
export type { CommandItem } from './commandPaletteStore'
export { Chip } from './Chip'
export { ExpiryChip } from './ExpiryChip'
export type { ExpiryChipProps } from './ExpiryChip'
export { ExpiryStates, expiryChipInfo } from './expiry'
export type { ExpiryChipInfo } from './expiry'
export type { ChipProps, ChipTone } from './Chip'
export { ConfirmDialog } from './ConfirmDialog'
export type { ConfirmDialogProps } from './ConfirmDialog'
export { DataTable } from './DataTable'
export type { DataColumn, DataTableProps, RowAction, SortState, SortValue } from './DataTable'
export { EMPTY_RANGE, inDateRange } from './dateRange'
export type { DateRange } from './dateRange'
export { EmptyState } from './EmptyState'
export { exportChildren } from './exportChildren'
export type { ExportChildren, ExportChildrenSpec } from './exportChildren'
export type { EmptyStateProps } from './EmptyState'
export { DateRangeFilter, Filters, SelectFilter } from './Filters'
export { ExportCompanyProvider, FilterScope } from './FilterScope'
export type { FilterScopeProps } from './FilterScope'
export { useAppliedFilters, useExportHeading, useRegisterFilter } from './filterScopeContext'
export type { ExportHeading } from './filterScopeContext'
export {
  createFilterRegistry,
  dateRangeFilterText,
  filterItemText,
  filtersSentence,
  formatFilterDate,
  joinFilterValues,
  textFilterValue,
} from './filterRegistry'
export type { AppliedFilter, FilterRegistry, FilterSnapshot } from './filterRegistry'
export type { DateRangeFilterProps, FilterOption, FiltersProps, SelectFilterProps } from './Filters'
export { HelpTip } from './HelpTip'
export type { HelpTipProps } from './HelpTip'
export { DateInput, DateTimeInput, Field, Form, NumberInput, Select, TextArea, TextInput, Toggle } from './Form'
export { useFormFieldName } from './formContext'
export { keepEditsWhileSaving } from './keepEdits'
export { DateField } from './DateField'
export type { DateFieldProps } from './DateField'
export { DateTimeField } from './DateTimeField'
export type { DateTimeFieldProps } from './DateTimeField'
export type { FieldProps, FormProps, SelectOption, SelectProps, TextInputProps, ToggleProps } from './Form'
export { ListPager } from './ListPager'
export type { ListPagerProps } from './ListPager'
export { matchesQ, normalizeQ } from './matchesQ'
export { PAGE_SIZE_OPTIONS, pageSizeOptions } from './pageSize'
export { Modal } from './Modal'
export { RouteMap } from './RouteMap'
export type { RouteMapProps, RouteMapStop } from './RouteMap'
export { accuracyOf, fitProjection, isGeoPoint, stateOf } from './routeMapRules'
export type { GeoPoint, PinAccuracy, PinState } from './routeMapRules'
export type { ModalProps } from './Modal'
export { PhoneInput } from './PhoneInput'
export { CallingCodeInput, PhoneRow } from './CallingCodeInput'
export { PhoneListInput, parsePhoneList } from './PhoneListInput'
export type { PhoneListInputProps } from './PhoneListInput'
export { RemountOnSearch } from './RemountOnSearch'
export { formatPhone, formatPhoneInput, isValidPhone, normalizePhone, normalizeStoredPhone, phoneDigits, phonePlaceholder } from './phone'
export { Panel } from './Panel'
export type { PanelProps } from './Panel'
export { QBox } from './QBox'
export { ZoomPhoto } from './ZoomPhoto'
export type { ZoomPhotoProps } from './ZoomPhoto'
// 'check' de la maqueta (el mismo del aviso de éxito): estados vacíos "todo resuelto".
export { IconCheck, IconEye, IconEyeOff, IconPlus, IconUpload } from './icons'
export {
  IconBasket,
  IconBox,
  IconCart,
  IconCash,
  IconChart,
  IconCheckin,
  IconClip,
  IconClock,
  IconDoc,
  IconGear,
  IconGrid,
  IconLayers,
  IconLock,
  IconPencil,
  IconPhoneFormat,
  IconPin,
  IconPrint,
  IconRoute,
  IconScan,
  IconSwap,
  IconPercent,
  IconTag,
  IconTruck,
  IconUsers,
  IconVolume,
  IconVolumeOff,
  IconWarehouse,
} from './screenIcons'
export type { QBoxProps } from './QBox'
export { LangChoice, asLangCode, useLangChoice } from './LangChoice'
export type { LangChoiceProps, LangCode } from './LangChoice'
export { SearchMultiSelect, SearchSelect } from './SearchSelect'
export type { SearchMultiSelectProps, SearchSelectProps } from './SearchSelect'
export { SearchMultiSelectInput } from './SearchMultiSelectInput'
export type { SearchMultiSelectInputProps } from './SearchMultiSelectInput'
export { SignaturePad } from './SignaturePad'
export type { SignaturePadProps } from './SignaturePad'
export { hasInk, inkLength, signatureSvg, signatureToPng, strokePath, toSignaturePoint, SIGNATURE_HEIGHT, SIGNATURE_WIDTH } from './signature'
export type { SignaturePoint, SignatureStroke } from './signature'
export { Spinner } from './Spinner'
export { SummaryBar } from './SummaryBar'
export type { SummaryBarProps, SummaryItem, SummaryTone } from './SummaryBar'
export { SplitPane } from './SplitPane'
export type { SplitPaneProps } from './SplitPane'
export {
  clampSplitRatio,
  ratioFromPointer,
  readSplitRatio,
  splitBounds,
  splitStorageKey,
  SPLIT_DEFAULT_RATIO,
  SPLIT_MAX_RATIO,
  SPLIT_MIN_PX,
  SPLIT_MIN_RATIO,
  SPLIT_STACK_BELOW,
} from './splitRatio'
export type { SpinnerProps } from './Spinner'
export { Tabs } from './Tabs'
export type { TabItem, TabsProps } from './Tabs'
export { getTheme, initTheme, setTheme, THEME_STORAGE_KEY, useTheme } from './theme'
export type { Theme } from './theme'
export { toast } from './toast'
export { CARDS_QUERY, useMediaQuery } from './useMediaQuery'
export { useElementHeight, useElementWidth } from './useElementWidth'
export { BRAND_PRESETS, brandChecks, brandChecksPass, brandColors, brandCssVars, contrastRatio, deriveBar, DEFAULT_BRAND, hueDistance, isDefaultBrand, isValidHex, normalizeHex, onColor, parseBranding, presetById, serializeBranding, validateBrandingJson } from './brandTheme'
export type { BrandCheck, BrandPreset, BrandSettings, BrandValidation, ThemeMode } from './brandTheme'
export { applyBrandVars, setBrandPreview } from './brandPreview'
export { TenantBrand } from './TenantBrand'
export { isInvertedSlot, LOGO_ACCEPT, LOGO_MAX_BYTES, LOGO_SLOTS, pickLogoUrl, useCompanyLogos } from './brandLogos'
export type { CompanyLogos, LogoKind, LogoSlot } from './brandLogos'
export { brandLogoKeys, useBrandLogoList } from './brandLogosApi'
export type { BrandLogoDto } from './brandLogosApi'
