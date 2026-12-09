import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import WorkflowsPage from './pages/WorkflowsPage.vue';
import SkillsPage from './pages/SkillsPage.vue';
import EditorPage from './pages/EditorPage.vue';
import RunsPage from './pages/RunsPage.vue';
import LearningPage from './pages/LearningPage.vue';
import ConnectionsPage from './pages/ConnectionsPage.vue';
import SettingsPage from './pages/SettingsPage.vue';
import './style.css';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/workflows' },
    { path: '/workflows', component: WorkflowsPage },
    { path: '/workflows/new', component: WorkflowsPage, props: { creating: true } },
    { path: '/workflows/:name', component: EditorPage, props: true },
    { path: '/skills', component: SkillsPage },
    { path: '/runs', component: RunsPage },
    { path: '/learning', component: LearningPage },
    { path: '/connections', component: ConnectionsPage },
    { path: '/settings', component: SettingsPage },
  ],
});

createApp(App).use(router).mount('#app');
