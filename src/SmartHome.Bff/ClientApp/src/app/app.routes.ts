import { Routes } from '@angular/router';
import { Domain } from './domain/domain';
import { Rooms } from './rooms/rooms';
import { Scenes } from './scenes/scenes';

export const routes: Routes = [
  { path: 'devices', component: Domain },
  { path: 'rooms', component: Rooms },
  { path: 'scenes', component: Scenes },
  { path: '', pathMatch: 'full', redirectTo: 'devices' },
  { path: '**', redirectTo: 'devices' },
];
