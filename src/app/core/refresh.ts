import { DataService } from './data.service';

/** Quanto a versão provisória finge esperar, igual ao modo demonstração da versão de verdade. */
const STAND_IN_MS = 600;

/**
 * Puxar para recarregar chama `DataService.refresh()` (resolve quando o servidor respondeu, rejeita se falhar).
 * Enquanto ela não existe, espera STAND_IN_MS e resolve: os dados já chegam sozinhos (onSnapshot).
 * Quando o DataService ganhar o refresh(), esta função passa a usá-lo sem mudar nada aqui.
 */
export function refreshData(data: DataService): Promise<void> {
  const refresh = (data as { refresh?: () => Promise<void> }).refresh;
  if (typeof refresh === 'function') return refresh.call(data);
  return new Promise((resolve) => setTimeout(resolve, STAND_IN_MS));
}
