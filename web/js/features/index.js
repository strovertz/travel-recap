// web-features entry: registers trip tabs, the personal documents page, the reminders settings section and the PWA.
import './strings.js';
import { registerTripTab, registerSettingsSection, registerRoute } from '../core/router.js';
import { renderItinerary } from './itinerary.js';
import { renderExpenses } from './expenses.js';
import { renderTripDocuments, renderMyDocuments } from './documents.js';
import { renderChecklists } from './checklists.js';
import { renderReminders } from './reminders.js';
import { initPWA } from './pwa.js';

registerTripTab({ id: 'itinerary', label: { en: 'Itinerary', pt: 'Roteiro' }, order: 15, render: renderItinerary });
registerTripTab({ id: 'expenses', label: { en: 'Expenses', pt: 'Despesas' }, order: 50, render: renderExpenses });
registerTripTab({ id: 'documents', label: { en: 'Documents', pt: 'Documentos' }, order: 60, render: renderTripDocuments });
registerTripTab({ id: 'checklists', label: { en: 'Checklists', pt: 'Checklists' }, order: 70, render: renderChecklists });

registerSettingsSection({ id: 'reminders', label: { en: 'Reminders', pt: 'Lembretes' }, order: 30, render: renderReminders });

registerRoute('#/documents', (container) => renderMyDocuments(container));

initPWA();
