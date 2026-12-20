import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CoupleFact, CoupleFactsComponent } from './couple-facts.component';

const FACTS: CoupleFact[] = [
  { id: 'cor', label: 'Cor favorita', emoji: '🎨', example: 'Verde-água' },
  { id: 'serie', label: 'Série', emoji: '📺', example: 'A que eu sempre revejo' },
  { id: 'doce', label: 'Doce', emoji: '🍫', example: 'Brigadeiro de colher' },
];

const meta: Meta<CoupleFactsComponent> = {
  title: 'Componentes/Coisinhas do casal',
  component: CoupleFactsComponent,
  tags: ['autodocs'],
  argTypes: { edit: { action: 'edit' }, pickSpotify: { action: 'pickSpotify' }, save: { action: 'save' } },
  args: { facts: FACTS, partnerName: 'Dany', theirs: { cor: 'Verde-água', serie: 'Dark' }, mine: { cor: 'Lilás' }, editing: false },
  render: (args) => ({
    props: args,
    template: `<div style="max-width:350px"><mm-couple-facts [facts]="facts" [partnerName]="partnerName" [theirs]="theirs" [mine]="mine" [(editing)]="editing" [spotifyPick]="spotifyPick" (pickSpotify)="pickSpotify($event)" (edit)="edit($event)" (save)="save($event)" /></div>`,
  }),
};
export default meta;
type Story = StoryObj<CoupleFactsComponent>;

export const LadoALado: Story = { name: 'Lado a lado' };
export const Editando: Story = { args: { editing: true } };
export const Vazio: Story = { args: { theirs: {}, mine: {} } };
export const MusicaDoSpotify: Story = {
  name: 'Música do Spotify',
  args: {
    facts: [...FACTS, { id: 'musica', label: 'Música', emoji: '🎵', example: 'Nome ou link do Spotify', spotify: true }],
    theirs: { cor: 'Verde-água', musica: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC' },
    mine: { cor: 'Lilás', musica: 'Evidências' },
  },
};
export const EditandoComSpotify: Story = {
  name: 'Editando, com o botão do Spotify',
  args: { ...MusicaDoSpotify.args, editing: true, spotifyPick: true },
};
