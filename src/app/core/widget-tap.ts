import { Capacitor } from '@capacitor/core';

/** Tocar no widget abre o app por um destes endereços. Começam igual ao da volta do Spotify, mas com outro destino. */
const WIDGET_PAGES: Readonly<Record<string, string>> = {};
/** A tela pedida pelo toque, ou undefined se o endereço não é de widget. */
export const widgetPage = (url: string | undefined): string | undefined => (url && Object.hasOwn(WIDGET_PAGES, url) ? WIDGET_PAGES[url] : undefined);

/** Roda antes do app abrir. Toque no widget com o app fechado: já abre na janela, sem piscar a tela Hoje. */
export async function catchWidgetTap(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { App } = await import('@capacitor/app');
    const page = widgetPage((await App.getLaunchUrl())?.url);
    if (page) history.replaceState(null, '', '#' + page);
  } catch {
    /* abre normal */
  }
}
