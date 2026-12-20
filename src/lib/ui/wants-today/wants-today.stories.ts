import type { Meta, StoryObj } from '@storybook/angular-vite';
import { WantsTodayComponent } from './wants-today.component';
import { WantItem } from './wants-today.logic';

const NAMORO: WantItem[] = [
  { id: 'carinho', label: 'Carinho', low: 'Menos', high: 'Mais' },
  { id: 'atencao', label: 'Atenção / conversa', low: 'Quero espaço', high: 'Quero grude' },
  { id: 'comida', label: 'Comida', low: 'Menos', high: 'Mais' },
  { id: 'sexo', label: 'Sexo', low: 'Menos', high: 'Mais', intimate: true },
  { id: 'intensidade', label: 'Intensidade', low: 'Mais suave', high: 'Mais intenso', intimate: true },
];
const agora = new Date();
const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), 10, 12).toISOString();

const meta: Meta<WantsTodayComponent> = {
  title: 'Componentes/O que a pessoa quer hoje',
  component: WantsTodayComponent,
  tags: ['autodocs'],
  args: {
    name: 'Dany', wants: NAMORO, personId: 'dany', intimateOpen: true, loading: false,
    values: { carinho: 90, atencao: 75, comida: 50, sexo: 60, intensidade: 35 },
    changes: [{ kind: 'quero', at: hoje }],
  },
  render: (args) => ({ props: args, template: `<div style="max-width:350px"><mm-wants-today [name]="name" [wants]="wants" [values]="values" [personId]="personId" [intimateOpen]="intimateOpen" [changes]="changes" [loading]="loading" /></div>` }),
};
export default meta;
type Story = StoryObj<WantsTodayComponent>;

export const Destaque: Story = {};
export const Menos: Story = { args: { values: { carinho: 10, atencao: 50, comida: 60 } } };
export const Empate: Story = { args: { values: { carinho: 90, atencao: 10, comida: 50 } } };
export const EmpateDeTres: Story = { args: { values: { carinho: 80, atencao: 80, comida: 80 } } };
export const TudoNoMeio: Story = { args: { values: { carinho: 50, atencao: 50, comida: 50 } } };
export const FaltaMarcar: Story = { args: { values: { carinho: 70 } } };
export const IntimoNaoConfirmado: Story = { name: 'Namoro não confirmado', args: { intimateOpen: false } };
export const DiaAnterior: Story = { args: { changes: [{ kind: 'quero', at: new Date(agora.getTime() - 26 * 3_600_000).toISOString() }] } };
export const SemHora: Story = { args: { changes: [] } };
export const SemNada: Story = { args: { values: {}, changes: [] } };
export const Carregando: Story = { args: { loading: true } };
