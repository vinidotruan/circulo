import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { ButtonComponent } from '../../lib/ui';
import { InviteService } from '../core/invite.service';

/** Os dois botões de convidar com um toque. */
@Component({
  selector: 'mm-invite-buttons',
  imports: [ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mm-button size="lg" [block]="true" (click)="invites.invite('namoro', nickname())">Convidar namorado(a)</mm-button>
    <mm-button size="lg" [block]="true" (click)="invites.invite('amizade', nickname())">Convidar amigo(a)</mm-button>
  `,
  styles: `:host { display: flex; flex-direction: column; gap: var(--mm-space-3); }`,
})
export class InviteButtonsComponent {
  protected readonly invites = inject(InviteService);
  readonly nickname = input('');
}
