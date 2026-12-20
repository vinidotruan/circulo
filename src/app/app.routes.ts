import { Routes } from '@angular/router';
import { redirectIfSignedIn, requireAuth, requireLogin } from './core/auth/auth.guard';

export const routes: Routes = [
  {
    path: 'entrar',
    canActivate: [redirectIfSignedIn],
    title: 'Entrar · Círculo',
    loadComponent: () => import('./pages/login.page').then((m) => m.LoginPage),
  },
  {
    // Só pede login: é aqui que quem ainda não tem a chave neste aparelho resolve isso.
    path: 'chave',
    canActivate: [requireLogin],
    title: 'Sua chave · Círculo',
    loadComponent: () => import('./pages/chave.page').then((m) => m.ChavePage),
  },
  {
    path: 'convite/:code',
    canActivate: [requireAuth],
    title: 'Convite · Círculo',
    loadComponent: () => import('./pages/convite.page').then((m) => m.ConvitePage),
  },
  {
    // Sem login de propósito: é o link público de exclusão de conta que a Play Store pede.
    path: 'excluir-conta',
    title: 'Excluir conta · Círculo',
    loadComponent: () => import('./pages/excluir-conta.page').then((m) => m.ExcluirContaPage),
  },
  {
    path: '',
    canActivate: [requireAuth],
    loadComponent: () => import('./pages/shell.page').then((m) => m.ShellPage),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'habitos' },
      { path: 'pessoas', title: 'Pessoas · Círculo', loadComponent: () => import('./pages/pessoas.page').then((m) => m.PessoasPage) },
      { path: 'habitos', title: 'Hábitos · Círculo', loadComponent: () => import('./pages/habitos.page').then((m) => m.HabitosPage) },
      { path: 'convidar', title: 'Adicionar · Círculo', loadComponent: () => import('./pages/convidar.page').then((m) => m.ConvidarPage) },
      { path: 'perfil', title: 'Perfil · Círculo', loadComponent: () => import('./pages/perfil.page').then((m) => m.PerfilPage) },
    ],
  },
  { path: '**', redirectTo: 'habitos' },
];
