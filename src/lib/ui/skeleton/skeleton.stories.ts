import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CoupleFactsComponent } from '../couple-facts/couple-facts.component';
import { MuralComponent } from '../mural/mural.component';
import { PersonCardComponent } from '../person-card/person-card.component';
import { WantSliderComponent } from '../want-slider/want-slider.component';
import { SkeletonComponent, SkeletonGroupComponent } from './skeleton.component';

/**
 * Bloco no lugar do que ainda não chegou. Aparece só se a espera passar de 150 ms, tem a mesma
 * altura do conteúdo final e fica parado (sem brilho) com movimento reduzido.
 */
const meta: Meta<SkeletonComponent> = {
  title: 'Componentes/Esqueleto',
  component: SkeletonComponent,
  tags: ['autodocs'],
  decorators: [(story) => ({ ...story(), moduleMetadata: { imports: [SkeletonGroupComponent, PersonCardComponent, WantSliderComponent, MuralComponent, CoupleFactsComponent] } })],
  argTypes: { shape: { control: 'inline-radio', options: ['line', 'pill', 'block', 'circle'] } },
  args: { shape: 'line', width: '12em' },
  render: (args) => ({ props: args, template: `<mm-skeleton [shape]="shape" [width]="width" [height]="height" />` }),
};
export default meta;
type Story = StoryObj<SkeletonComponent>;

export const Linha: Story = {};

export const Formas: Story = {
  render: () => ({
    template: `
      <div style="display:flex;flex-direction:column;gap:16px;max-width:350px">
        <mm-skeleton-group label="Carregando exemplos">
          <mm-skeleton width="60%" />
          <div style="display:flex;gap:8px">
            <mm-skeleton shape="pill" width="76px" height="44px" />
            <mm-skeleton shape="pill" width="98px" height="44px" />
          </div>
          <mm-skeleton shape="circle" width="60px" height="60px" />
          <mm-skeleton shape="block" height="92px" />
        </mm-skeleton-group>
      </div>`,
  }),
};

export const LinhaDoTamanhoDoTexto: Story = {
  name: 'Linha do tamanho do texto',
  render: () => ({
    template: `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 24px;max-width:420px;align-items:start">
        <h2 style="margin:0;font-size:var(--mm-text-lg);outline:1px dashed var(--mm-border-strong)">Dany</h2>
        <h2 style="margin:0;font-size:var(--mm-text-lg);outline:1px dashed var(--mm-border-strong)"><mm-skeleton width="4em" /></h2>
        <p style="margin:0;font-size:var(--mm-text-sm);outline:1px dashed var(--mm-border-strong)">Hoje: Carente</p>
        <p style="margin:0;font-size:var(--mm-text-sm);outline:1px dashed var(--mm-border-strong)"><mm-skeleton width="8em" /></p>
      </div>`,
  }),
};

export const CartaoDePessoa: Story = {
  name: 'Cartão de pessoa',
  render: () => ({
    template: `
      <div style="display:flex;flex-direction:column;gap:16px;max-width:350px">
        <mm-person-card name="" [nameLoading]="true" [relationLoading]="true" [statusLoading]="true" />
        <mm-person-card name="Dany" relation="namoro" [statusLoading]="true" />
        <mm-person-card name="Dany" relation="namoro" mood="carente" when="há 20 min" />
      </div>`,
  }),
};

export const Barrinha: Story = {
  render: () => ({
    template: `
      <div style="display:flex;flex-direction:column;gap:16px;max-width:350px">
        <mm-want-slider label="Carinho" [loading]="true" />
        <mm-want-slider label="Carinho" [value]="70" />
      </div>`,
  }),
};

export const MuralECoisinhas: Story = {
  name: 'Mural e coisinhas',
  render: () => ({
    props: { facts: [{ id: 'cor', label: 'Cor favorita', emoji: '🎨', example: 'Verde-água' }] },
    template: `
      <div style="display:flex;flex-direction:column;gap:16px;max-width:350px">
        <mm-mural partnerName="Dany" [loading]="true" />
        <mm-couple-facts [facts]="facts" partnerName="Dany" [loading]="true" />
      </div>`,
  }),
};
