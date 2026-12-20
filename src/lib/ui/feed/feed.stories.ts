import type { Meta, StoryObj } from '@storybook/angular-vite';
import { moodDef } from '../mood';
import { FeedComponent, FeedItem } from './feed.component';

const ITEMS: FeedItem[] = [
  { id: '1', personId: 'dany', name: 'Dany', when: 'há 20 min', mood: moodDef('carente'), text: 'nós dois' },
  { id: '2', personId: 'dany', name: 'Dany', when: 'há 2 h', text: 'Boa sorte na reunião hoje. Vai dar tudo certo!', emoji: '🍀' },
  { id: '3', personId: 'ana', name: 'Ana', when: 'há 2 h', mood: moodDef('alegre'), text: 'trabalho novo' },
  { id: '5', personId: 'ana', name: 'Ana', when: 'há 3 h', kind: 'quero', text: 'Conversa ↑, Rolê / comida ↓' },
  { id: '6', personId: 'dany', name: 'Dany', when: 'há 4 h', kind: 'coisinhas', text: 'Série: Dark' },
  { id: '4', personId: 'pedro', name: 'Pedro', when: 'há 5 h', mood: moodDef('cansado') },
];

const meta: Meta<FeedComponent> = {
  title: 'Componentes/Novidades',
  component: FeedComponent,
  tags: ['autodocs'],
  argTypes: { open: { action: 'open' } },
  args: { items: ITEMS, title: 'Novidades' },
  render: (args) => ({
    props: args,
    template: `<div style="max-width:390px;padding:0 var(--mm-page-pad);box-sizing:border-box;overflow:hidden"><mm-feed [items]="items" [title]="title" (open)="open($event)" /></div>`,
  }),
};
export default meta;
type Story = StoryObj<FeedComponent>;

export const VariasPessoas: Story = { name: 'Várias pessoas' };
export const UmCard: Story = { name: 'Um card só', args: { items: ITEMS.slice(0, 1) } };
export const Vazio: Story = { name: 'Vazio (não aparece)', args: { items: [] } };
