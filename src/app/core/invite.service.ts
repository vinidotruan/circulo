import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import type { Relation } from '../../lib/ui';
import { APP_CONFIG } from './config';
import { DataService } from './data.service';
import { HapticsService } from './haptics.service';
import { ToastService } from './toast.service';

/** Quem convida não precisa dar apelido: o convite aparece em Pessoas com este nome. */
export const INVITE_LABEL: Record<Relation, string> = { namoro: 'Convite de namoro', amizade: 'Convite de amizade' };

/**
 * Link público de um convite (hash routing). Dentro do app o endereço da página é local, por isso o do site.
 * A relação vai junto só pra tela de cadastro dizer do que é o convite; quem decide é o que está no banco.
 */
export function inviteUrl(code: string, relation: Relation): string {
  const site = Capacitor.isNativePlatform() && APP_CONFIG.siteUrl ? APP_CONFIG.siteUrl : new URL('.', document.baseURI).href;
  return `${site}#/convite/${code}?r=${relation}`;
}

/** Lê o caminho de um convite (`/convite/<código>?r=<relação>`). Link antigo não diz a relação: vem null. */
export function parseInvite(router: Router, path: unknown): { code: string; relation: Relation | null } | null {
  if (typeof path !== 'string') return null;
  const tree = router.parseUrl(path);
  const [page, code, ...rest] = tree.root.children['primary']?.segments.map((s) => s.path) ?? [];
  if (page !== 'convite' || !code || rest.length) return null;
  const r = tree.queryParams['r'];
  return { code, relation: r === 'namoro' || r === 'amizade' ? r : null };
}

/** Criar e mandar convite com um toque. */
@Injectable({ providedIn: 'root' })
export class InviteService {
  private readonly data = inject(DataService);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);
  private readonly router = inject(Router);
  /** Convite criado e não mandado (fechou o compartilhar): o próximo toque usa o mesmo, em vez de empilhar convites. */
  private readonly unsent = new Map<Relation, string>();

  async invite(relation: Relation, nickname = ''): Promise<void> {
    const name = nickname.trim();
    let code = name ? undefined : this.unsent.get(relation);
    if (!code || !this.data.people().some((p) => p.inviteCode === code)) {
      const made = this.data.createInvite(name || INVITE_LABEL[relation], relation);
      code = made.code;
      // O compartilhar abre já, no mesmo toque (depois de esperar a rede, o iPhone recusa). O convite é gravado em paralelo.
      made.saved.catch(() => {
        this.unsent.delete(relation);
        this.toast.show('Não deu pra criar esse convite. Tenta de novo?');
      });
      if (!name) this.unsent.set(relation, code);
    }
    const result = await this.send(code, relation);
    if (result === 'canceled') return this.toast.show('Não mandou? O convite fica em Pessoas, com o link.');
    this.unsent.delete(relation);
    if (result === 'shared') this.haptics.success();
  }

  /** Abre o compartilhar do aparelho; sem ele, copia o link. */
  async send(code: string, relation: Relation): Promise<'shared' | 'copied' | 'canceled' | 'shown'> {
    const url = inviteUrl(code, relation);
    const text = relation === 'namoro'
      ? 'Meu convite no Círculo, pra gente fazer hábitos em dupla. É só abrir e criar a conta:'
      : 'Meu convite no Círculo, pra gente fazer hábitos em dupla. É só abrir e criar a conta:';
    try {
      if (Capacitor.isNativePlatform()) await Share.share({ title: 'Círculo', text, url, dialogTitle: 'Mandar convite' });
      else if (navigator.share) await navigator.share({ title: 'Círculo', text, url });
      else return await this.copy(url, code);
      this.toast.show('Convite pronto! Vale 7 dias, pra uma pessoa só.');
      return 'shared';
    } catch (e) {
      if (e instanceof Error && (e.name === 'AbortError' || /cancel/i.test(e.message))) return 'canceled';
      return this.copy(url, code);
    }
  }

  private async copy(url: string, code: string): Promise<'copied' | 'shown'> {
    try {
      await navigator.clipboard.writeText(url);
      this.toast.show('Link copiado! Cola na conversa com a pessoa.');
      return 'copied';
    } catch {
      // Nem copiar deu: mostra o link na tela do convite.
      await this.router.navigate(['/pessoas']);
      return 'shown';
    }
  }
}
