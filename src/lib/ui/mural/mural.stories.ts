import type { Meta, StoryObj } from '@storybook/angular-vite';
import { MuralComponent, MuralNote } from './mural.component';

const NOTES: MuralNote[] = [
  { id: '3', text: 'Comprei aquele chá que você gosta', emoji: '🍵', reaction: '🥰', mine: true, when: 'há 5 min' },
  { id: '2', text: 'Boa sorte na reunião hoje. Vai dar tudo certo!', reaction: '💜', mine: false, when: 'há 2 h' },
  { id: '1', text: 'Saudade.', mine: false, when: 'ontem' },
];

const DRAWING = '1;11,500,330,480,230,390,190,290,210,230,300,240,420,330,560,430,660,500,760,570,660,670,560,760,420,770,300,710,210,610,190,520,230,500,330;41,425,375;41,575,375;30,405,485,450,535,500,550,550,535,595,485';

const SHAKY = '1;51,500,330,500,330,480,230,390,190,290,210,230,300,240,420,330,560,430,660,500,760,570,660,670,560,760,420,770,300,710,210,610,190,520,230,500,330;41,425,375;41,575,375;30,405,485,450,535,500,550,550,535,595,485';

const meta: Meta<MuralComponent> = {
  title: 'Componentes/Mural',
  component: MuralComponent,
  tags: ['autodocs'],
  argTypes: { post: { action: 'post' }, react: { action: 'react' }, remove: { action: 'remove' } },
  args: { partnerName: 'Dany', notes: NOTES },
  render: (args) => ({
    props: args,
    template: `<div style="max-width:360px"><mm-mural [notes]="notes" [partnerName]="partnerName" (post)="post($event)" (react)="react($event)" (remove)="remove($event)" /></div>`,
  }),
};
export default meta;
type Story = StoryObj<MuralComponent>;

export const ComRecados: Story = { name: 'Com recados' };
export const ComDesenho: Story = {
  name: 'Com desenho',
  args: { notes: [{ id: '4', text: '', drawing: DRAWING, mine: false, when: 'há 1 min' }, ...NOTES] },
  render: (args) => ({
    props: args,
    template: `<div style="max-width:360px"><mm-mural [notes]="notes" [partnerName]="partnerName" [canDraw]="true" /></div>`,
  }),
};
/** O rosto em traço normal e o coração no pincel tremidinho, no mesmo desenho. */
export const DesenhoTremidinho: Story = {
  args: { notes: [{ id: '5', text: '', drawing: SHAKY, mine: false, when: 'há 1 min' }] },
  render: ComDesenho.render,
};
export const Vazio: Story = { args: { notes: [] } };
