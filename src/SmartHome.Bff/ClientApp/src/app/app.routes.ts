import { Routes } from '@angular/router';
import { Domain } from './domain/domain';

export const routes: Routes = [
  { path: 'd/:category', component: Domain },
  { path: '', pathMatch: 'full', redirectTo: 'd/light' },
  { path: '**', redirectTo: 'd/light' },
];
