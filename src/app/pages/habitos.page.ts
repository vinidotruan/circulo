import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { ButtonComponent } from '../../lib/ui';
import { MascoteComponent, type MascoteState } from '../../lib/ui/mascote/mascote.component';
import { HABIT_ICONS, HABIT_ICON_DEFAULT, HabitIconComponent, guessHabitIcon } from '../../lib/ui/habit-icon/habit-icon.component';
import { HapticsService } from '../core/haptics.service';
import { HabitCard, HabitsService, DuoInvite, MAX_HABITS } from '../core/habits/habits.service';
import type { Habit, HabitUnit } from '../core/habits/habit-types';

const SUGGESTIONS: { emoji: string; name: string; unit: HabitUnit; usual: number }[] = [
  { emoji: '📖', name: 'Ler', unit: 'min', usual: 10 },
  { emoji: '💧', name: 'Beber água', unit: 'vezes', usual: 6 },
  { emoji: '🚶', name: 'Caminhar', unit: 'min', usual: 20 },
];
const DAY_LETTERS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const WEEKDAY = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
/** Quanto tempo o "Boa!" fica na tela com o Desfazer. */
const UNDO_MS = 4000;
/** Ícones no traço da barra de abas (24 px, 1.9). */
const CHECK = 'M20 6 9 17l-5-5';

@Component({
  selector: 'mm-habitos-page',
  imports: [ButtonComponent, MascoteComponent, HabitIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mm-page" [class.hb-with-toast]="undo()">
      @switch (view()) {
        @case ('novo') {
          <form class="hb-form" (submit)="create($event)">
            <button type="button" class="hb-link hb-back" (click)="view.set('lista')">Voltar</button>
            <h1 class="mm-h1">Novo hábito</h1>
            <fieldset class="hb-emojis">
              <legend class="mm-label">Ícone</legend>
              @for (i of icons; track i.id) {
                <label class="hb-emoji" [class.on]="form().emoji === i.id">
                  <input type="radio" name="emoji" [value]="i.id" [checked]="form().emoji === i.id" [attr.aria-label]="i.label" (change)="pickIcon(i.id)" />
                  <mm-habit-icon [icon]="i.id" />
                </label>
              }
            </fieldset>
            <div class="mm-field">
              <label class="mm-label" for="hb-nome">Nome</label>
              <input id="hb-nome" class="mm-input" maxlength="24" autocomplete="off" placeholder="Ex.: Ler, Alongar"
                [value]="form().name" (input)="patch({ name: $any($event.target).value })" />
            </div>
            <div class="hb-measure">
              <fieldset class="hb-seg">
                <legend class="mm-label">Como medir</legend>
                <label [class.on]="form().unit === 'min'"><input type="radio" name="unit" [checked]="form().unit === 'min'" (change)="patch({ unit: 'min', usual: 15 })" />Tempo</label>
                <label [class.on]="form().unit === 'vezes'"><input type="radio" name="unit" [checked]="form().unit === 'vezes'" (change)="patch({ unit: 'vezes', usual: 1 })" />Vezes</label>
              </fieldset>
              <div class="mm-field">
                <label class="mm-label" for="hb-usual">{{ form().unit === 'min' ? 'Minutos' : 'Vezes' }}</label>
                <input id="hb-usual" class="mm-input" type="number" inputmode="numeric" min="1" [max]="form().unit === 'min' ? 120 : 20"
                  [value]="form().usual" (input)="patch({ usual: +$any($event.target).value })" />
              </div>
              <span class="mm-muted hb-small">{{ form().unit === 'min' ? 'O "Feito" usa esse valor para registrar com 1 toque. Dá para mudar depois.' : 'Vezes de costume. Cada toque em "+1" soma 1.' }}</span>
            </div>
            @if (habits.canDuo() && habits.people().length) {
              <fieldset class="hb-duo">
                <legend class="mm-label">Fazer em dupla (opcional)</legend>
                <div class="hb-row" role="radiogroup" aria-label="Fazer em dupla">
                  <button type="button" role="radio" class="hb-chip" [class.on]="!form().with" [attr.aria-checked]="!form().with" (click)="patch({ with: undefined })">Só eu</button>
                  @for (p of habits.people(); track p.id) {
                    <button type="button" role="radio" class="hb-chip" [class.on]="form().with === p.id" [attr.aria-checked]="form().with === p.id" (click)="patch({ with: p.id })">{{ p.name }}</button>
                  }
                </div>
                <span class="mm-muted hb-small">A pessoa recebe o pedido e vê em quais dias você fez. Nunca quanto.</span>
              </fieldset>
            }
            <!-- Ordem do Design (05:39): dupla antes do botão, para ninguém criar sem ver a opção. -->
            <div class="hb-say"><mm-mascote state="hoje" [size]="48" /><p>Comece pequeno. Dois ou três hábitos já é bastante.</p></div>
            <p class="hb-priv"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="14" r="7"/><path d="M12 10v4l2 2M10 3h4"/></svg><span><strong>Hábito leva tempo.</strong> Num estudo, ficar automático levou uns 2 meses em média, e variou muito de pessoa para pessoa. Pular um dia não estraga nada.</span></p>
            @if (error()) { <p class="hb-error" role="alert">{{ error() }}</p> }
            <mm-button size="lg" type="submit" [block]="true" [loading]="busy()" [disabled]="!form().name.trim() || !(form().usual > 0)">Criar hábito</mm-button>
          </form>
        }
        @default {
          <header class="hb-head">
            <h1 class="mm-h1">Hábitos</h1>
            @if (habits.habits().length) {
              <p class="hb-points"><strong>{{ habits.points() }}</strong> {{ habits.points() === 1 ? 'ponto' : 'pontos' }} nesta semana</p>
            }
          </header>

          @for (inv of habits.invites(); track inv.entry.duoId) {
            <section class="hb-card hb-invite" aria-label="Pedido de dupla">
              <p><strong>{{ inv.name }}</strong> quer fazer <mm-habit-icon class="hb-inline" [icon]="inv.entry.emoji" [size]="18" /> {{ inv.entry.name }} em dupla com você.</p>
              <p class="mm-muted hb-small">Vocês veem só se cada um fez no dia. Nada de tempo nem de valor.</p>
              <div class="hb-row">
                <mm-button variant="secondary" (click)="decline(inv)">Agora não</mm-button>
                <mm-button (click)="accept(inv)" [loading]="busy()">Aceitar</mm-button>
              </div>
            </section>
          }

          @if (!habits.loaded()) {
            <p class="mm-muted hb-wait" role="status"><mm-mascote state="espera" [size]="32" /><span>Abrindo seus hábitos…</span></p>
          } @else if (!habits.habits().length) {
            <section class="hb-empty">
              <div class="hb-say"><mm-mascote state="hoje" [size]="48" /><p>Comece pequeno. Poucos minutos por dia já contam.</p></div>
              <h2 class="mm-h2">Comece pequeno</h2>
              <p class="mm-muted">Um hábito de poucos minutos por dia. Toque em um para começar ou crie o seu.</p>
              <div class="hb-sugs">
                @for (s of suggestions; track s.name) {
                  <button type="button" class="hb-sug" (click)="startWith(s)"><mm-habit-icon [icon]="s.emoji" [size]="20" /> {{ s.name }}</button>
                }
              </div>
              <button type="button" class="hb-add" (click)="startWith()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                Criar do meu jeito
              </button>
            </section>
          } @else {
            <div class="hb-say" aria-live="polite"><mm-mascote [state]="say().fire" [size]="48" [pulse]="pulse()" />@for (t of [say().text]; track t) { <p class="hb-fala">{{ t }}</p> }</div>
            @for (e of habits.ended(); track e) {
              <p class="hb-ended" role="status">A dupla de {{ e }} terminou. O hábito continua seu.
                <button type="button" class="hb-link" (click)="habits.ended.set([])">Ok</button></p>
            }
            <ul class="hb-list" [class.muitos]="habits.cards().length >= 3">
              @for (c of habits.cards(); track c.habit.id) {
                <li class="hb-card" [class.celebra]="justDone() === c.habit.id" [style.--i]="$index">
                  <div class="hb-top">
                    <span class="hb-emo" aria-hidden="true"><mm-habit-icon [icon]="c.habit.emoji" /></span>
                    <div class="hb-title">
                      <strong>{{ c.habit.name }}</strong>
                      <span class="mm-muted hb-small">{{ c.today ? 'Hoje: ' + amount(c.habit, c.today) : 'Ainda não hoje' }}</span>
                    </div>
                    @if (c.habit.unit === 'vezes') {
                      <button type="button" class="hb-done" (click)="quick(c, 1)" [attr.aria-label]="'Mais uma vez em ' + c.habit.name">+1</button>
                    } @else if (!c.today) {
                      <button type="button" class="hb-done" (click)="quick(c, c.habit.usual)" [attr.aria-label]="'Feito: ' + c.habit.usual + ' minutos de ' + c.habit.name">Feito</button>
                    } @else {
                      <span class="hb-ok">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path [attr.d]="check" pathLength="1" /></svg>
                        Feito hoje
                      </span>
                    }
                  </div>
                  <div class="hb-week" role="img" [attr.aria-label]="weekLabel('Você', c.mine)">
                    <span class="hb-who">Você</span>
                    @for (d of c.mine; track $index) { <span class="hb-day" [class.on]="d" [class.today]="$index === todayIndex()" [class.future]="$index > todayIndex()">{{ letters[$index] }}</span> }
                  </div>
                  @if (c.duo; as duo) {
                    @if (duo.status === 'ativa') {
                      <div class="hb-week" role="img" [attr.aria-label]="weekLabel(duo.name, duo.theirs)">
                        <span class="hb-who">{{ duo.name }}</span>
                        @for (d of duo.theirs; track $index) { <span class="hb-day pair" [class.on]="d" [class.today]="$index === todayIndex()" [class.future]="$index > todayIndex()">{{ letters[$index] }}</span> }
                      </div>
                      <p class="hb-small hb-together">{{ duo.together }} {{ duo.together === 1 ? 'dia juntos' : 'dias juntos' }}</p>
                    } @else if (duo.status === 'esperando') {
                      <p class="mm-muted hb-small">Esperando {{ duo.name }} aceitar a dupla.</p>
                    } @else {
                      <p class="mm-muted hb-small">{{ duo.name }} preferiu não fazer em dupla agora.</p>
                    }
                  }
                  <div class="hb-row hb-actions">
                    <button type="button" class="hb-link" (click)="openSheet(c)">Ajustar hoje</button>
                    <button type="button" class="hb-link" (click)="menu.set(menu() === c.habit.id ? '' : c.habit.id)" [attr.aria-expanded]="menu() === c.habit.id">Mais</button>
                  </div>
                  @if (menu() === c.habit.id) {
                    <div class="hb-row hb-actions">
                      @if (c.duo) { <button type="button" class="hb-link" (click)="leaveDuo(c.habit)">Sair da dupla</button> }
                      <button type="button" class="hb-link hb-danger" (click)="remove(c.habit)">{{ confirmRemove() === c.habit.id ? 'Tocar de novo para apagar' : 'Apagar hábito' }}</button>
                    </div>
                  }
                </li>
              }
              @if (habits.habits().length < max) {
                <li><button type="button" class="hb-add" (click)="startWith()">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                  Novo hábito
                </button></li>
              }
            </ul>
          }

          @if (habits.error() || error()) { <p class="hb-error" role="alert">{{ habits.error() || error() }}</p> }

          <div class="hb-notes">
          @if (habits.habits().length) {
            <p class="hb-rule"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg><span>+1 por dia feito. +1 extra quando a dupla também fez. Zera na segunda.</span></p>
          }
          <p class="hb-priv">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
            <span>Seus hábitos vão cifrados: nem o servidor consegue ler. O dia vira às 4h.</span>
          </p>
          </div>
          @if (habits.habits().length || habits.invites().length) {
            <button type="button" class="hb-link hb-danger" (click)="wipe()">{{ confirmWipe() ? 'Tocar de novo para apagar todos os hábitos' : 'Apagar só os hábitos' }}</button>
          }
        }
      }
    </div>

    @if (sheet(); as s) {
      <div class="hb-scrim" (click)="sheet.set(null)"></div>
      <section class="hb-sheet" role="dialog" aria-modal="true" [attr.aria-label]="'Registrar ' + s.habit.name">
        <h2 class="mm-h2 hb-sheet-title"><mm-habit-icon [icon]="s.habit.emoji" /> {{ s.habit.name }}</h2>
        <p class="hb-value" aria-live="polite">{{ amount(s.habit, s.value) }}</p>
        @if (s.habit.unit === 'min') {
          <div class="hb-row">
            <button type="button" class="hb-step" (click)="step(-5)" aria-label="Menos 5 minutos">−5</button>
            <button type="button" class="hb-step" (click)="step(5)" aria-label="Mais 5 minutos">+5</button>
          </div>
          <div class="hb-row">
            @for (m of [10, 15, 30, 45]; track m) { <button type="button" class="hb-chip" [class.on]="s.value === m" (click)="setValue(m)">{{ m }} min</button> }
          </div>
        } @else {
          <div class="hb-row">
            <button type="button" class="hb-step" (click)="step(-1)" aria-label="Uma vez a menos">−1</button>
            <button type="button" class="hb-step" (click)="step(1)" aria-label="Uma vez a mais">+1</button>
          </div>
        }
        <div class="hb-row">
          <mm-button variant="secondary" (click)="sheet.set(null)">Cancelar</mm-button>
          <mm-button (click)="saveSheet()" [loading]="busy()">Salvar</mm-button>
        </div>
      </section>
    }

    @if (undo(); as u) {
      <div class="hb-toast" role="status" animate.leave="saindo">
        <span>Boa! {{ u.label }}</span>
        <button type="button" (click)="undoLast()">Desfazer</button>
      </div>
    }
  `,
})
export class HabitosPage implements OnInit, OnDestroy {
  protected readonly habits = inject(HabitsService);
  private readonly haptics = inject(HapticsService);

  protected readonly icons = HABIT_ICONS;
  /** Ícone escolhido à mão: o nome para de trocar o ícone sozinho. */
  private iconPicked = false;
  protected readonly suggestions = SUGGESTIONS;
  protected readonly letters = DAY_LETTERS;
  protected readonly max = MAX_HABITS;

  protected readonly view = signal<'lista' | 'novo'>('lista');
  protected readonly form = signal<{ emoji: string; name: string; unit: HabitUnit; usual: number; with?: string }>(this.blank());
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly menu = signal('');
  protected readonly confirmRemove = signal('');
  protected readonly confirmWipe = signal(false);
  protected readonly sheet = signal<{ habit: Habit; value: number } | null>(null);
  protected readonly undo = signal<{ habitId: string; before: number; label: string } | null>(null);
  private undoTimer?: ReturnType<typeof setTimeout>;
  private celebrateTimer?: ReturnType<typeof setTimeout>;
  /** O cartão que acabou de receber um "Feito": ganha a celebração (selo, check, dia de hoje). */
  protected readonly justDone = signal('');
  /** Sobe a cada "Feito": o mascote pula mesmo quando já estava aceso. */
  protected readonly pulse = signal(0);

  protected readonly check = CHECK;

  /** A fala do mascote no topo da lista: segue o que falta hoje. */
  protected readonly say = computed<{ fire: MascoteState; text: string }>(() => {
    const cards = this.habits.cards();
    const left = cards.filter((c) => !c.today).length;
    // Sem cobrança nem "falta N" (pesquisa de retenção; tabela do Design em lista-cartoes/LEIA.md).
    if (left === cards.length) return { fire: 'hoje', text: `${WEEKDAY[this.habits.thisWeek().indexOf(this.habits.today())]} é dia de ir com calma. Um registro pequeno também vale.` };
    const done = cards.length - left;
    if (left) return { fire: 'acesa', text: done === 1 ? 'Um feito hoje. O resto, só se der.' : `${done} feitos hoje. O resto, só se der.` };
    return { fire: 'comemora', text: 'Tudo feito hoje. Bonito de ver.' };
  });

  protected readonly todayIndex = computed(() => this.habits.thisWeek().indexOf(this.habits.today()));

  /** Hábitos é a tela inicial do Círculo e fica aberta muito tempo: voltar ao app relê (no máximo 1 vez por minuto). */
  private readonly onVisible = () => document.visibilityState === 'visible' && void this.habits.open();

  ngOnInit(): void {
    void this.habits.open();
    document.addEventListener('visibilitychange', this.onVisible);
  }

  ngOnDestroy(): void {
    clearTimeout(this.undoTimer);
    clearTimeout(this.celebrateTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
  }

  private blank() {
    return { emoji: HABIT_ICON_DEFAULT, name: '', unit: 'min' as HabitUnit, usual: 15 };
  }

  protected patch(p: Partial<ReturnType<HabitosPage['form']>>): void {
    // Enquanto a pessoa não escolhe o ícone, ele segue o nome ("Meditar" → meditar; sem palpite, o neutro).
    if (p.name !== undefined && !this.iconPicked) p = { ...p, emoji: guessHabitIcon(p.name) };
    this.form.update((f) => ({ ...f, ...p }));
    this.error.set('');
  }

  protected startWith(s?: (typeof SUGGESTIONS)[number]): void {
    this.form.set(s ? { ...s } : this.blank());
    this.iconPicked = !!s;
    this.error.set('');
    this.view.set('novo');
  }

  protected pickIcon(id: string): void {
    this.iconPicked = true;
    this.patch({ emoji: id });
  }

  protected amount(h: Habit, v: number): string {
    return h.unit === 'min' ? `${v} min` : v === 1 ? '1 vez' : `${v} vezes`;
  }

  protected weekLabel(who: string, days: boolean[]): string {
    const n = days.filter(Boolean).length;
    return `${who}: ${n} de 7 dias nesta semana`;
  }

  protected async create(e: Event): Promise<void> {
    e.preventDefault();
    await this.run(async () => {
      await this.habits.add(this.form());
      this.view.set('lista');
    });
  }

  /** Toque rápido: 1 toque e já conta. O "Boa!" some sozinho, com Desfazer. */
  protected async quick(c: HabitCard, add: number): Promise<void> {
    // Celebração otimista (Design, animações #2): começa no toque, antes da rede responder.
    clearTimeout(this.celebrateTimer);
    this.justDone.set(c.habit.id);
    this.pulse.update((n) => n + 1);
    this.celebrateTimer = setTimeout(() => this.justDone.set(''), 900);
    await this.run(async () => {
      const value = c.habit.unit === 'vezes' ? c.today + add : add;
      const before = await this.habits.log(c.habit.id, value);
      this.showUndo(c.habit, before, value);
    });
  }

  protected openSheet(c: HabitCard): void {
    this.sheet.set({ habit: c.habit, value: c.today || c.habit.usual });
  }

  protected step(n: number): void {
    this.sheet.update((s) => s && { ...s, value: Math.max(0, Math.min(s.habit.unit === 'min' ? 120 : 20, s.value + n)) });
  }

  protected setValue(v: number): void {
    this.sheet.update((s) => s && { ...s, value: v });
  }

  protected async saveSheet(): Promise<void> {
    const s = this.sheet();
    if (!s) return;
    await this.run(async () => {
      const before = await this.habits.log(s.habit.id, s.value);
      this.sheet.set(null);
      this.showUndo(s.habit, before, s.value);
    });
  }

  private showUndo(h: Habit, before: number, value: number): void {
    this.haptics.success();
    clearTimeout(this.undoTimer);
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    this.undo.set({ habitId: h.id, before, label: value ? `${h.name}: ${this.amount(h, value)}` : `${h.name} desmarcado` });
    this.undoTimer = setTimeout(() => this.undo.set(null), UNDO_MS);
    // O aviso não pode tapar as ações do fim da tela: o padding inferior abre espaço e, se a pessoa já estava no fim,
    // o conteúdo sobe junto. Movimento reduzido: sobe de uma vez.
    if (atBottom) requestAnimationFrame(() => {
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: still ? 'auto' : 'smooth' });
    });
  }

  protected async undoLast(): Promise<void> {
    const u = this.undo();
    if (!u) return;
    clearTimeout(this.undoTimer);
    this.undo.set(null);
    await this.run(() => this.habits.log(u.habitId, u.before));
  }

  protected async accept(inv: DuoInvite): Promise<void> {
    await this.run(() => this.habits.accept(inv));
  }

  protected async decline(inv: DuoInvite): Promise<void> {
    await this.run(() => this.habits.decline(inv));
  }

  protected async leaveDuo(h: Habit): Promise<void> {
    await this.run(() => this.habits.leaveDuo(h.id));
    this.menu.set('');
  }

  protected async remove(h: Habit): Promise<void> {
    if (this.confirmRemove() !== h.id) {
      this.confirmRemove.set(h.id);
      return;
    }
    await this.run(() => this.habits.remove(h.id));
    this.confirmRemove.set('');
    this.menu.set('');
  }

  protected async wipe(): Promise<void> {
    if (!this.confirmWipe()) {
      this.confirmWipe.set(true);
      return;
    }
    await this.run(() => this.habits.wipe());
    this.confirmWipe.set(false);
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await work();
    } catch (e) {
      console.warn('[hábitos]', e);
      this.error.set(e instanceof Error && e.message && !e.message.startsWith('[') ? e.message : 'Não deu certo agora. Tenta de novo?');
    } finally {
      this.busy.set(false);
    }
  }
}
