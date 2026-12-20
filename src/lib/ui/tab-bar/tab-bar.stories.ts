import type { Meta, StoryObj } from '@storybook/angular-vite';
import { DEFAULT_TABS, Tab, TabBarComponent } from './tab-bar.component';

const meta: Meta<TabBarComponent> = {
  title: 'Componentes/Barra de abas',
  component: TabBarComponent,
  tags: ['autodocs'],
  args: { active: 'hoje' },
  render: (args) => ({
    props: { ...args, padrao: DEFAULT_TABS },
    template: `<div style="max-width:390px"><mm-tab-bar [tabs]="tabs ?? padrao" [(active)]="active" /></div>`,
  }),
};
export default meta;
type Story = StoryObj<TabBarComponent>;

export const Padrao: Story = {};
export const Pessoas: Story = { args: { active: 'pessoas' } };

const doApp = (badge: number): Tab[] => [
  { id: 'hoje', label: 'Hoje', icon: 'humor' },
  { id: 'pessoas', label: 'Pessoas', icon: 'pessoas', badge, badgeLabel: `${badge} pedidos recebidos` },
  { id: 'convidar', label: 'Adicionar', icon: 'adicionar' },
  { id: 'perfil', label: 'Perfil', icon: 'perfil' },
];
export const ComPedidos: Story = { args: { tabs: doApp(2) } };
export const ComMuitosPedidos: Story = { args: { tabs: doApp(12), active: 'pessoas' } };
