import { useMemo, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '@components/Text';
import { getAccessToken } from '@config/axios';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { fileSource, type SalesCatalogBrand, type SalesCatalogItem } from '@services/salesApi';
import { LIVE_SOURCE, type SalesSource } from '@services/salesSource';
import {
  canAdjustPrice, cartLineAmount, cartLineDiscount, cartLineNet, cartLinePacks, cartPendingSummary, cartQuantity, cartSummary, effectivePrice, isAdjustedPrice, lineConfirmed, lineOfferPack, money,
  offerPackOf, packExamples, packIssue, packNumber, packOf, packStep, parseNumber,
  pendingIssue, priceAboveListIssue, priceFloorIssue, removeFromCart, setCartPending, setCartPrice, setCartQuantity, stepCartQuantity, withPartial, type CartLine,
  type WizardState,
} from '@utils/salesOrderRules';
import type { KitPieceInput, StockInput } from '@utils/salesStockRules';
import PackQtyFields from './PackQtyFields';
import { PackLineMoney, PackOfferHint } from './PackPriceInfo';
import StockInfo from './StockInfo';
import { Badge, Button, Help, SectionTitle } from './ui';

// Lote 226 — paso 2 del pedido en el teléfono: los PRODUCTOS. Pestañas por marca (solo marcas con productos activos; los sin marca al final); arriba de cada marca
// sus ofertas vigentes como tarjetas con foto, precio y + / −; debajo la lista completa de la marca (SKU, nombre, precio de la lista del cliente o la general) con
// su casilla de cantidad: teclear una cantidad agrega la línea. El carrito (`CartBar`) va fijo abajo; tocarlo muestra las líneas para corregir o quitar.
// Lote 235: cada renglón (lista, oferta y carrito) dice «Disponible: N» en el almacén de la orden, marca el backorder si se pide de más (no bloquea) y la nota de
// otros almacenes (`StockInfo`). Lote 236: el kit de oferta dice «Se pueden armar: N» con su desglose por pieza.
// El vendedor no teclea precios, salvo (requerimiento 7) en la combinación producto + cliente con «Permitir ajuste del vendedor»: ahí baja el precio de la línea
// hasta el mínimo (`PriceAdjust`). Los kits ajustables se piden con las piezas del catálogo (ajustarlas se hace en la web).
// 2026-12-30 (parte 3, precio por paquete en la oferta): si la oferta que dio el precio trae un paquete con precio, bajo el precio por unidad sale «3 por $5.00».
// «Solo por paquete» usa las casillas Paquetes / Unidades de la parte 2 con las unidades de ese paquete; «suelto o por paquete» deja pedir cualquier cantidad. Con
// paquetes completos, el renglón (aquí y en el carrito) muestra cantidad × precio por unidad, importe, descuento por paquete y neto; el carrito suma el ahorro.

const NO_BRAND = '__none__';
const ALL_BRANDS = '__all__';
const brandKey = (b: SalesCatalogBrand) => b.brand ?? NO_BRAND;
const matches = (q: string, ...texts: (string | null | undefined)[]) => {
  const n = q.trim().toLocaleLowerCase();
  return n === '' || texts.some((x) => (x ?? '').toLocaleLowerCase().includes(n));
};

// Lote 267: con la fuente LOCAL los productos y precios salen de lo descargado (el precio del cliente) y `stockNote` dice de cuándo son las existencias.
export default function ProductsStep({ tenantId, state, onChange, stock, warehouseId, source = LIVE_SOURCE, stockNote }: { tenantId: number; state: WizardState; onChange: (next: (s: WizardState) => WizardState) => void; stock?: StockInput | null; warehouseId?: string | null; source?: SalesSource; stockNote?: string | null }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const catalog = useQuery({
    queryKey: ['sales-catalog', source.mode, tenantId, state.clientPublicId ?? ''],
    queryFn: () => source.catalog(tenantId, state.clientPublicId!),
    enabled: !!state.clientPublicId,
    staleTime: 60_000,
  });
  const brands = useMemo(() => (catalog.data?.brands ?? []).filter((b) => b.offers.length + b.products.length > 0), [catalog.data]);
  // Requerimiento ventas 4: «Todos» es la pestaña por omisión (productos y ofertas de todas las marcas); una marca la filtra
  const [tab, setTab] = useState(ALL_BRANDS);
  const [q, setQ] = useState('');
  const current = tab === ALL_BRANDS ? undefined : brands.find((b) => brandKey(b) === tab);
  const brandName = (b: SalesCatalogBrand | undefined) => b?.brand ?? t('SALES_ORDER.PRODUCTS.NO_BRAND');
  const scope = current ? [current] : brands;
  const products = useMemo(() => scope.flatMap((b) => b.products).filter((p) => matches(q, p.sku, p.name)), [scope, q]);
  const offers = useMemo(() => scope.flatMap((b) => b.offers), [scope]);

  const set = (item: SalesCatalogItem, text: string) => onChange((s) => ({ ...s, cart: setCartQuantity(s.cart, item, text) }));
  const step = (item: SalesCatalogItem, delta: number) => onChange((s) => ({ ...s, cart: stepCartQuantity(s.cart, item, delta) }));

  if (catalog.isError) return <Text style={styles.err}>{t(source.mode === 'LOCAL' ? 'SALES_OFFLINE.LOCAL_ERROR' : 'SALES_ORDER.NO_SIGNAL')}</Text>;
  if (catalog.isPending) return <ActivityIndicator color={colors.primary} />;
  if (brands.length === 0) return <Help>{t('SALES_ORDER.PRODUCTS.EMPTY')}</Help>;

  return (
    <View style={styles.step}>
      <SectionTitle>{t('SALES_ORDER.PRODUCTS.TITLE')}</SectionTitle>
      {stockNote ? <Help>{stockNote}</Help> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityLabel={t('SALES_ORDER.PRODUCTS.BRANDS')}>
        <Pressable
          onPress={() => { setTab(ALL_BRANDS); setQ(''); }}
          style={[styles.tab, !current ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}
          accessibilityRole="tab"
          accessibilityState={{ selected: !current }}
        >
          <Text style={[styles.tabText, { color: !current ? colors.primaryContrast : colors.text }]} numberOfLines={1}>{t('SALES_ORDER.PRODUCTS.ALL_BRANDS')}</Text>
        </Pressable>
        {brands.map((b) => {
          const on = !!current && brandKey(b) === brandKey(current);
          return (
            <Pressable
              key={brandKey(b)}
              onPress={() => { setTab(brandKey(b)); setQ(''); }}
              style={[styles.tab, on ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.tabText, { color: on ? colors.primaryContrast : colors.text }]} numberOfLines={1}>{brandName(b)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {offers.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.sub}>{t('SALES_ORDER.PRODUCTS.OFFERS')}</Text>
          {offers.map((o) => (
            <OfferCard key={o.productPublicId} tenantId={tenantId} photos={catalog.data?.photosEnabled !== false} item={o} quantity={cartQuantity(state.cart, o.productPublicId)} onStep={(d) => step(o, d)} onSet={(text) => set(o, text)} stock={stock} warehouseId={warehouseId} pieces={state.cart.find((l) => l.productPublicId === o.productPublicId)?.components} line={state.cart.find((l) => l.productPublicId === o.productPublicId)} />
          ))}
        </View>
      ) : null}

      <View style={styles.block}>
        <Text style={styles.sub}>{current ? t('SALES_ORDER.PRODUCTS.ALL', { brand: brandName(current) }) : t('SALES_ORDER.PRODUCTS.ALL_PRODUCTS')}</Text>
        <TextInput style={styles.search} value={q} onChangeText={setQ} placeholder={t('SALES_ORDER.PRODUCTS.SEARCH')} accessibilityLabel={t('SALES_ORDER.PRODUCTS.SEARCH')} autoCapitalize="none" autoCorrect={false} />
        {products.length === 0 ? <Help>{t('SALES_ORDER.PRODUCTS.NO_MATCH')}</Help> : null}
        {products.map((p) => {
          const qty = cartQuantity(state.cart, p.productPublicId);
          const canSell = p.price != null;
          const line = state.cart.find((l) => l.productPublicId === p.productPublicId);
          const pack = packOf(p);   // 2026-12-30: la regla va con el precio de ESTE cliente
          return (
            <View key={p.productPublicId} style={[styles.prod, qty ? { borderColor: colors.primary } : null]}>
              {catalog.data?.photosEnabled !== false ? <ProductPhoto tenantId={tenantId} item={p} size={64} /> : null}
              <View style={styles.flex}>
                <Text style={styles.sku}>{p.sku}</Text>
                <Text style={styles.name}>{p.name}</Text>
                <PackHint pack={pack} />
                <View style={styles.inline}>
                  <Text style={canSell ? styles.price : styles.noPrice}>{canSell ? money(p.price) : t('SALES_ORDER.PRODUCTS.NO_PRICE')}</Text>
                  {p.isKit ? <Badge label={t('SALES_ORDER.PRODUCTS.KIT')} /> : null}
                  {canSell ? <PriceKind source={p.priceSource} adjusted={!!line && isAdjustedPrice(line)} /> : null}
                </View>
                {canSell ? <PackOfferHint pack={offerPackOf(p)} unitPrice={p.price} testID={`pack-offer-hint-${p.sku}`} /> : null}
                <StockInfo stock={stock} warehouseId={warehouseId} productPublicId={p.productPublicId} quantity={qty} />
              </View>
              {pack ? (
                // V14: se vende solo por paquete para este cliente → Paquetes y Unidades amarradas, con − / + de paquete en paquete
                <PackQtyFields sku={p.sku} name={p.name || p.sku} pack={pack} units={qty} onUnits={(text) => set(p, text)} onStep={(d) => step(p, d)} editable={canSell} canLess={!!qty} />
              ) : (
                <TextInput
                  style={[styles.qty, !canSell && styles.disabled]}
                  value={qty}
                  onChangeText={(text) => set(p, text)}
                  editable={canSell}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  accessibilityLabel={t('SALES_ORDER.PRODUCTS.QTY_OF', { sku: p.sku })}
                />
              )}
              <PackError sku={p.sku} pack={pack} quantity={qty} />
              {line ? <CartLineMoney line={line} testID={`pack-money-${p.sku}`} /> : null}
              {canAdjustPrice(p) ? <PriceAdjust item={p} line={line} onChange={(text) => onChange((s) => ({ ...s, cart: setCartPrice(s.cart, p, text) }))} /> : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** 2026-12-15 (requerimiento 6): «Paquete de N» en chico (solo si se vende solo por paquete). */
function PackHint({ pack }: { pack: number | null | undefined }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  if (!pack) return null;
  return <Text style={styles.muted}>{t('SALES_ORDER.PRODUCTS.PACK_OF', { n: packNumber(pack) })}</Text>;
}

/** 2026-12-30 (parte 3): las cuentas de una línea del carrito con descuento por paquete (cantidad × precio, importe, descuento y neto); sin descuento, nada. */
function CartLineMoney({ line, testID }: { line: CartLine; testID?: string }) {
  return (
    <PackLineMoney
      quantity={lineConfirmed(line)} unitPrice={effectivePrice(line)} amount={cartLineAmount(line)} discount={cartLineDiscount(line)} net={cartLineNet(line)}
      packs={cartLinePacks(line)} testID={testID}
    />
  );
}

/** 2026-12-15 (requerimiento 6): la cantidad escrita no es múltiplo del paquete — el aviso en rojo, a todo lo ancho bajo la fila (bloquea avanzar y enviar). */
function PackError({ sku, pack, quantity }: { sku: string; pack: number | null | undefined; quantity: string }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const bad = packIssue(quantity, pack);
  if (bad === null) return null;
  const [a, b, c] = packExamples(bad).map(packNumber);
  return (
    <Text style={styles.packErr} accessibilityRole="alert">
      {t('SALES_ORDER.PRODUCTS.PACK_ERROR', { sku, n: packNumber(bad), a, b, c })}
    </Text>
  );
}

/**
 * 2026-12-15 (requerimiento 7): el precio editable de la combinación producto + cliente con ajuste permitido — el de lista de referencia y el mínimo, y en rojo el
 * error si baja del mínimo o sube del de lista (bloquea avanzar y enviar). Se escribe con el teclado decimal una vez que el producto está en el carrito.
 */
function PriceAdjust({ item, line, onChange }: { item: SalesCatalogItem; line: CartLine | undefined; onChange: (text: string) => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const below = line ? priceFloorIssue(line) : null;
  const above = line && below === null ? priceAboveListIssue(line) : null;
  return (
    <View style={styles.adjust}>
      <View style={styles.adjustRow}>
        <TextInput
          style={[styles.adjustInput, !line && styles.disabled, below !== null || above !== null ? styles.inputError : null]}
          value={line?.typedPrice ?? ''}
          onChangeText={(text) => onChange(text.replace(/[^\d.,]/g, ''))}
          editable={!!line}
          keyboardType="decimal-pad"
          placeholder={money(item.price)}
          accessibilityLabel={t('SALES_ORDER.PRODUCTS.ADJUST_PRICE_OF', { sku: item.sku })}
        />
        <Text style={styles.muted}>{t('SALES_ORDER.PRODUCTS.ADJUST_HINT', { list: money(item.price), min: money(item.minPrice) })}</Text>
      </View>
      {below !== null ? <Text style={styles.packErr} accessibilityRole="alert">{t('SALES_ORDER.PRODUCTS.BELOW_MIN', { sku: item.sku, min: money(below) })}</Text> : null}
      {above !== null ? <Text style={styles.packErr} accessibilityRole="alert">{t('SALES_ORDER.PRODUCTS.ABOVE_LIST', { sku: item.sku, price: money(above) })}</Text> : null}
    </View>
  );
}

/** Requerimiento ventas 8: el tipo del precio aplicado (oferta, especial del cliente, de la cadena o regular), igual que los chips de la web. Req. 7: «Precio ajustado». */
function PriceKind({ source, adjusted = false }: { source?: string | null; adjusted?: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  if (adjusted) return <Badge label={t('SALES_ORDER.PRODUCTS.PRICE_ADJUSTED')} />;
  if (source === 'OFFER') return <Badge label={t('SALES_ORDER.PRODUCTS.PRICE_OFFER')} />;
  if (source === 'CLIENT_LIST') return <Badge label={t('SALES_ORDER.PRODUCTS.PRICE_SPECIAL')} />;
  if (source === 'CHAIN_LIST') return <Badge label={t('SALES_ORDER.PRODUCTS.PRICE_CHAIN')} />;
  return <Text style={styles.muted}>{t('SALES_ORDER.PRODUCTS.PRICE_REGULAR')}</Text>;
}

/** Requerimiento ventas 3: la foto del producto en su fila; un toque la amplía para enseñársela al cliente. */
function ProductPhoto({ tenantId, item, size }: { tenantId: number; item: SalesCatalogItem; size: number }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(false);
  const name = item.name || item.sku;
  const box = { width: size, height: size, borderRadius: 8 };
  if (!item.imagePublicId || failed) return <View style={[box, styles.offerEmpty]}><Text style={styles.muted}>—</Text></View>;
  const src = fileSource(tenantId, item.imagePublicId, getAccessToken(tenantId));
  return (
    <>
      <Pressable onPress={() => setZoom(true)} accessibilityRole="imagebutton" accessibilityLabel={t('SALES_ORDER.PRODUCTS.ZOOM_PHOTO', { name })}>
        <Image source={src} style={box} resizeMode="cover" onError={() => setFailed(true)} accessibilityLabel={name} />
      </Pressable>
      {zoom ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setZoom(false)}>
          <Pressable style={styles.zoomBackdrop} onPress={() => setZoom(false)} accessibilityRole="button" accessibilityLabel={t('SALES_ORDER.PRODUCTS.CLOSE_PHOTO')}>
            <Image source={src} style={styles.zoomImg} resizeMode="contain" accessibilityLabel={name} />
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

function OfferCard({ tenantId, photos, item, quantity, onStep, onSet, stock, warehouseId, pieces, line }: { tenantId: number; photos: boolean; item: SalesCatalogItem; quantity: string; onStep: (d: number) => void; onSet: (text: string) => void; stock?: StockInput | null; warehouseId?: string | null; pieces?: readonly KitPieceInput[] | null; line?: CartLine }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(false);
  const name = item.name || item.sku;
  const canSell = item.price != null;
  const pack = packOf(item);
  return (
    <View style={[styles.offer, quantity ? { borderColor: colors.primary, borderWidth: 2 } : null]}>
      {/* Lote 240: sin fotos en la compañía no hay recuadro; con foto, un toque la amplía */}
      {!photos ? null : item.imagePublicId && !failed ? (
        <Pressable onPress={() => setZoom(true)} accessibilityRole="imagebutton" accessibilityLabel={t('SALES_ORDER.PRODUCTS.ZOOM_PHOTO', { name })}>
          <Image source={fileSource(tenantId, item.imagePublicId, getAccessToken(tenantId))} style={styles.offerImg} resizeMode="cover" onError={() => setFailed(true)} accessibilityLabel={t('SALES_ORDER.PRODUCTS.OFFER_PHOTO', { name })} />
        </Pressable>
      ) : (
        <View style={[styles.offerImg, styles.offerEmpty]}><Text style={styles.muted}>{t('SALES_ORDER.PRODUCTS.NO_PHOTO')}</Text></View>
      )}
      {zoom && item.imagePublicId ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setZoom(false)}>
          <Pressable style={styles.zoomBackdrop} onPress={() => setZoom(false)} accessibilityRole="button" accessibilityLabel={t('SALES_ORDER.PRODUCTS.CLOSE_PHOTO')}>
            <Image source={fileSource(tenantId, item.imagePublicId, getAccessToken(tenantId))} style={styles.zoomImg} resizeMode="contain" accessibilityLabel={name} />
          </Pressable>
        </Modal>
      ) : null}
      <View style={styles.offerBody}>
        <Badge label={t('SALES_ORDER.PRODUCTS.OFFER')} />
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.muted}>{item.sku}</Text>
        <PackHint pack={pack} />
        <Text style={canSell ? styles.price : styles.noPrice}>{canSell ? money(item.price) : t('SALES_ORDER.PRODUCTS.NO_PRICE')}</Text>
        {canSell ? <PackOfferHint pack={offerPackOf(item)} unitPrice={item.price} testID={`pack-offer-hint-card-${item.sku}`} /> : null}
        <StockInfo stock={stock} warehouseId={warehouseId} productPublicId={item.productPublicId} quantity={quantity} pieces={pieces} />
        {pack ? null : (
        <View style={styles.stepper}>
          <Pressable style={[styles.stepBtn, (!canSell || !quantity) && styles.disabled]} disabled={!canSell || !quantity} onPress={() => onStep(-1)} accessibilityRole="button" accessibilityLabel={t('SALES_ORDER.PRODUCTS.LESS', { name })}>
            <Text style={styles.stepText}>−</Text>
          </Pressable>
          <TextInput style={styles.qty} value={quantity} onChangeText={onSet} editable={canSell} keyboardType="number-pad" placeholder="0" accessibilityLabel={t('SALES_ORDER.PRODUCTS.QTY_OF', { sku: item.sku })} />
          <Pressable style={[styles.stepBtn, !canSell && styles.disabled]} disabled={!canSell} onPress={() => onStep(1)} accessibilityRole="button" accessibilityLabel={t('SALES_ORDER.PRODUCTS.MORE', { name })}>
            <Text style={styles.stepText}>+</Text>
          </Pressable>
        </View>
        )}
        {pack ? null : <PackError sku={item.sku} pack={pack} quantity={quantity} />}
      </View>
      {/* V14: por paquete, las dos casillas van a todo lo ancho de la tarjeta (al lado de la foto no caben en 360 px) */}
      {pack ? <PackQtyFields sku={item.sku} name={name} pack={pack} units={quantity} onUnits={onSet} onStep={onStep} editable={canSell} canLess={!!quantity} testID={`pack-offer-${item.sku}`} /> : null}
      {pack ? <PackError sku={item.sku} pack={pack} quantity={quantity} /> : null}
      {line ? <CartLineMoney line={line} testID={`pack-money-card-${item.sku}`} /> : null}
    </View>
  );
}

/**
 * 2026-12-15 (requerimiento 9): con «Confirmar parcial», bajo cada línea del carrito: cuánto queda POR CONFIRMAR, lo confirmado y, en rojo, el problema (más que la
 * cantidad, decimales, paquete, kit entero), que bloquea avanzar y enviar.
 */
function PendingControl({ line, onPending }: { line: CartLine; onPending: (text: string) => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const issue = pendingIssue(line);
  return (
    <View style={styles.pendingBox}>
      <View style={styles.adjustRow}>
        <Text style={styles.name}>{t('SALES_ORDER.PARTIAL.PENDING')}</Text>
        <TextInput
          style={[styles.qty, issue ? styles.inputError : null]}
          value={line.pending ?? ''}
          placeholder="0"
          onChangeText={(text) => onPending(text.replace(/[^\d.]/g, ''))}
          keyboardType="decimal-pad"
          accessibilityLabel={t('SALES_ORDER.PARTIAL.PENDING_OF', { sku: line.sku })}
          testID={`pending-${line.sku}`}
        />
        <Text style={styles.muted}>{t('SALES_ORDER.PARTIAL.CONFIRMED', { n: packNumber(lineConfirmed(line)) })}</Text>
      </View>
      {issue ? <Text style={styles.packErr} accessibilityRole="alert">{t(`SALES_ORDER.ERRORS.${issue}`)}</Text> : null}
    </View>
  );
}

/** El carrito fijo abajo: conteo y subtotal; abierto, las líneas para corregir la cantidad o quitar. */
export function CartBar({ state, onChange, stock, warehouseId }: { state: WizardState; onChange: (next: (s: WizardState) => WizardState) => void; stock?: StockInput | null; warehouseId?: string | null }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const [open, setOpen] = useState(false);
  const sum = cartSummary(state.cart);
  const partial = state.partial === true;
  const pendingSum = cartPendingSummary(state.cart);
  const setQty = (id: string, text: string) => onChange((s) => ({ ...s, cart: s.cart.map((x) => (x.productPublicId === id ? { ...x, quantity: text } : x)) }));
  return (
    <>
      <Pressable style={styles.cartBar} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${t('SALES_ORDER.CART.SUMMARY', { lines: sum.lines, units: sum.units })}, ${money(sum.subtotal)}. ${t('SALES_ORDER.CART.SHOW')}`}>
        <Text style={styles.cartText}>{t('SALES_ORDER.CART.SUMMARY', { lines: sum.lines, units: sum.units })}</Text>
        <Text style={styles.cartTotal}>{money(sum.subtotal)}</Text>
        {sum.discount > 0 ? <Text style={styles.cartSaving} testID="cart-pack-savings">{t('SALES_ORDER.PACK_PRICE.SAVINGS_BAR', { amount: money(sum.discount) })}</Text> : null}
        {pendingSum.lines > 0 ? <Badge tone="caution" label={t('SALES_ORDER.PARTIAL.BAR', { amount: money(pendingSum.amount) })} /> : null}
        <Text style={styles.cartLink}>{t('SALES_ORDER.CART.SHOW')}</Text>
      </Pressable>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={styles.sheet}>
          <Text style={styles.sheetTitle} accessibilityRole="header">{t('SALES_ORDER.CART.TITLE')}</Text>
          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {state.cart.length === 0 ? <Help>{t('SALES_ORDER.CART.EMPTY')}</Help> : null}
            {/* requerimiento 9: la excepción; por omisión la orden se confirma completa */}
            {state.cart.length > 0 ? (
              <View style={styles.partialBox}>
                <Button
                  kind={partial ? 'primary' : 'outline'}
                  label={t(partial ? 'SALES_ORDER.PARTIAL.OFF' : 'SALES_ORDER.PARTIAL.ON')}
                  onPress={() => onChange((s) => withPartial(s, !partial))}
                  testID="partial-toggle"
                />
                <Help>{t(partial ? 'SALES_ORDER.PARTIAL.HELP_ON' : 'SALES_ORDER.PARTIAL.HELP_OFF')}</Help>
              </View>
            ) : null}
            {state.cart.map((l) => (
              <View key={l.productPublicId} style={styles.prod}>
                <View style={styles.flex}>
                  <Text style={styles.sku}>{l.sku}</Text>
                  <Text style={styles.name}>{l.name}</Text>
                  <PackHint pack={l.packQty} />
                  <PackOfferHint pack={lineOfferPack(l)} unitPrice={effectivePrice(l)} />
                  {/* parte 3: lo que se cobra por el renglón es el NETO; con descuento por paquete, el desglose va debajo */}
                  <Text style={styles.price}>{l.price == null ? '—' : money(cartLineNet(l))}</Text>
                  <StockInfo stock={stock} warehouseId={warehouseId} productPublicId={l.productPublicId} quantity={partial ? String(lineConfirmed(l)) : l.quantity} pieces={l.components} />
                </View>
                <View style={styles.cartActions}>
                  {l.packQty ? null : <TextInput style={styles.qty} value={l.quantity} onChangeText={(text) => setQty(l.productPublicId, text)} keyboardType="decimal-pad" accessibilityLabel={t('SALES_ORDER.PRODUCTS.QTY_OF', { sku: l.sku })} />}
                  <Button kind="danger" label={t('SALES_ORDER.CART.REMOVE')} onPress={() => onChange((s) => ({ ...s, cart: removeFromCart(s.cart, l.productPublicId) }))} />
                </View>
                {l.packQty ? (
                  // V14 también en el carrito: aquí el − no baja de un paquete (quitar es «Quitar»)
                  <PackQtyFields
                    sku={l.sku} name={l.name || l.sku} pack={l.packQty} units={l.quantity} testID={`pack-cart-${l.sku}`}
                    onUnits={(text) => setQty(l.productPublicId, text)}
                    onStep={(d) => setQty(l.productPublicId, String(Math.max(l.packQty ?? 1, packStep(parseNumber(l.quantity) ?? 0, l.packQty, d))))}
                  />
                ) : null}
                <PackError sku={l.sku} pack={l.packQty} quantity={l.quantity} />
                <CartLineMoney line={l} testID={`pack-money-cart-${l.sku}`} />
                {partial ? <PendingControl line={l} onPending={(text) => onChange((s) => ({ ...s, cart: setCartPending(s.cart, l.productPublicId, text) }))} /> : null}
              </View>
            ))}
          </ScrollView>
          <View style={styles.sheetFoot}>
            {sum.discount > 0 ? <Text style={styles.cartSaving} testID="cart-sheet-pack-savings">{t('SALES_ORDER.PACK_PRICE.SAVINGS_BAR', { amount: money(sum.discount) })}</Text> : null}
            <Text style={styles.cartTotal}>{`${t('SALES_ORDER.SUMMARY.SUBTOTAL')}: ${money(sum.subtotal)}`}</Text>
            {pendingSum.lines > 0 ? <Text style={styles.name}>{t('SALES_ORDER.PARTIAL.BAR', { amount: money(pendingSum.amount) })}</Text> : null}
            <Button label={t('SALES_ORDER.CART.HIDE')} onPress={() => setOpen(false)} />
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  step: { gap: 12 },
  block: { gap: 8 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  err: { color: colors.danger, textAlign: 'center' },
  tabs: { gap: 8, paddingVertical: 2 },
  tab: { borderWidth: 1, borderColor: colors.gray, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, minHeight: 38, justifyContent: 'center' },
  tabText: { fontSize: 14, fontWeight: '600' },
  sub: { fontSize: 15, fontWeight: '700', color: colors.text },
  search: { borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  prod: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 10 },
  // 2026-12-15 (requerimiento 6): el aviso del paquete, a todo lo ancho bajo la fila (la fila envuelve)
  packErr: { width: '100%', fontSize: 13, fontWeight: '600', color: colors.danger },
  // 2026-12-15 (requerimiento 7): el precio ajustado, a todo lo ancho bajo la fila
  adjust: { width: '100%', gap: 4 },
  adjustRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  adjustInput: { width: 110, borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 8, fontSize: 16, textAlign: 'right' },
  inputError: { borderColor: colors.danger },
  sku: { fontSize: 13, fontWeight: '700', color: colors.text },
  name: { fontSize: 14, color: colors.text },
  price: { fontSize: 14, fontWeight: '600', color: colors.text },
  noPrice: { fontSize: 13, color: colors.danger },
  muted: { fontSize: 12, color: colors.muted },
  qty: { width: 72, borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 8, fontSize: 16, textAlign: 'center' },
  disabled: { opacity: 0.45 },
  offer: { flexDirection: 'row', gap: 10, borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 10, flexWrap: 'wrap' },
  offerImg: { width: 96, height: 96, borderRadius: 10 },
  zoomBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  zoomImg: { width: '100%', height: '80%' },
  offerEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.backgroundSecondary, borderWidth: 1, borderColor: colors.gray },
  offerBody: { flex: 1, minWidth: 150, gap: 3 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  stepBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, fontWeight: '700', color: colors.primary },
  cartBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.backgroundSecondary },
  cartText: { flex: 1, minWidth: 140, fontSize: 14, color: colors.text },
  cartTotal: { fontSize: 16, fontWeight: '700', color: colors.text },
  cartLink: { fontSize: 13, fontWeight: '600', color: colors.primary },
  // 2026-12-30 (parte 3): «Ahorro por paquete: $2.00» en la barra y al pie del carrito
  cartSaving: { fontSize: 13, fontWeight: '700', color: colors.primary },
  cartActions: { alignItems: 'flex-end', gap: 6 },
  sheet: { flex: 1, backgroundColor: colors.background },
  sheetTitle: { fontSize: 20, fontWeight: '700', color: colors.text, padding: 20, paddingBottom: 8 },
  sheetBody: { paddingHorizontal: 20, gap: 8, paddingBottom: 20 },
  sheetFoot: { gap: 10, padding: 16, borderTopWidth: 1, borderTopColor: colors.gray },
  // 2026-12-15 (requerimiento 9): «Confirmar parcial» y lo por confirmar de cada línea (a todo lo ancho bajo la fila)
  partialBox: { gap: 6, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.gray, marginBottom: 4 },
  pendingBox: { width: '100%', gap: 4 },
});
