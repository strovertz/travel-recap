// Sample data for the dev server: trip "Europa 2026" with Ana (owner), Bruno (editor), Carla (viewer).
// Goes through the API handler so the data is exactly what the API would write.
export const USERS = {
  ana: 'dev:u1:ana@example.com:Ana',
  bruno: 'dev:u2:bruno@example.com:Bruno',
  carla: 'dev:u3:carla@example.com:Carla',
};

export async function seed(handler) {
  const call = async (token, method, path, body) => {
    const r = await handler({
      rawPath: `/api${path}`, rawQueryString: '', requestContext: { http: { method } },
      headers: { 'x-auth-token': token, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), isBase64Encoded: false,
    });
    const data = r.body ? JSON.parse(r.body) : null;
    if (r.statusCode >= 400) throw new Error(`seed ${method} ${path} -> ${r.statusCode} ${data?.error?.code}`);
    return data;
  };
  const { ana, bruno, carla } = USERS;

  const existing = await call(ana, 'GET', '/trips');
  const found = existing.find((x) => x.name === 'Europa 2026');
  if (found) return { tripId: found.id, created: false };

  await call(ana, 'PUT', '/me', { name: 'Ana', lang: 'pt', currency: 'EUR', homeIata: 'GRU' });
  await call(bruno, 'PUT', '/me', { name: 'Bruno', lang: 'pt', currency: 'BRL', homeIata: 'GRU' });
  await call(carla, 'PUT', '/me', { name: 'Carla', lang: 'en', currency: 'EUR', homeIata: 'GRU' });

  const trip = await call(ana, 'POST', '/trips', {
    name: 'Europa 2026', origin: 'São Paulo', startDate: '2026-12-20', endDate: '2027-01-08',
    currency: 'EUR', cover: '🇪🇺', status: 'booked',
  });
  const id = trip.id;
  for (const [token, role] of [[bruno, 'editor'], [carla, 'viewer']]) {
    const inv = await call(ana, 'POST', `/trips/${id}/invites`, { role });
    await call(token, 'POST', `/invites/${inv.token}/accept`);
  }

  const legs = [];
  for (const l of [
    { from: 'GRU', to: 'LIS', departAt: '2026-12-20T23:40', arriveAt: '2026-12-21T14:05', fromTz: 'America/Sao_Paulo', toTz: 'Europe/Lisbon', carrier: 'TAP', number: 'TP 82', pnr: 'ABC123' },
    { from: 'LIS', to: 'MAD', departAt: '2026-12-26T10:15', arriveAt: '2026-12-26T12:30', fromTz: 'Europe/Lisbon', toTz: 'Europe/Madrid', carrier: 'Iberia', number: 'IB 3101', pnr: 'DEF456' },
    { from: 'MAD', to: 'CDG', departAt: '2026-12-30T09:00', arriveAt: '2026-12-30T11:05', fromTz: 'Europe/Madrid', toTz: 'Europe/Paris', carrier: 'Air France', number: 'AF 1001', pnr: 'GHI789' },
    { from: 'CDG', to: 'GRU', departAt: '2027-01-08T22:30', arriveAt: '2027-01-09T05:50', fromTz: 'Europe/Paris', toTz: 'America/Sao_Paulo', carrier: 'Air France', number: 'AF 456', pnr: 'JKL012' },
  ]) legs.push(await call(ana, 'POST', `/trips/${id}/legs`, { mode: 'flight', ...l }));

  const seats = ['12A', '12B', '12C'];
  for (const leg of legs) {
    for (const [i, sub] of ['u1', 'u2', 'u3'].entries()) {
      await call(ana, 'PUT', `/trips/${id}/tickets/${leg.id}/${sub}`, { seat: seats[i], cabin: 'economy', baggage: '1x23kg', price: 450, currency: 'EUR' });
    }
  }

  await call(bruno, 'POST', `/trips/${id}/stays`, {
    kind: 'hotel', name: 'Hotel Alfama', address: 'Rua dos Remédios 1, Lisboa', lat: 38.7118, lon: -9.1300,
    checkIn: '2026-12-21', checkOut: '2026-12-26', rooms: [{ name: '101', members: ['u1', 'u2'] }, { name: '102', members: ['u3'] }],
    price: 900, currency: 'EUR', confirmation: 'HA-7781',
  });
  await call(bruno, 'POST', `/trips/${id}/stays`, {
    kind: 'rental', name: 'Apartamento Le Marais', address: 'Rue de Bretagne 10, Paris', lat: 48.8630, lon: 2.3620,
    checkIn: '2026-12-30', checkOut: '2027-01-08', rooms: [{ name: 'Apto', members: ['u1', 'u2', 'u3'] }],
    price: 1800, currency: 'EUR', confirmation: 'AB-55120',
  });
  await call(ana, 'POST', `/trips/${id}/activities`, { date: '2026-12-22', time: '10:00', title: 'Castelo de São Jorge', place: 'Lisboa' });
  await call(ana, 'POST', `/trips/${id}/activities`, { date: '2026-12-31', time: '20:00', title: 'Réveillon na Torre Eiffel', place: 'Paris' });

  await call(ana, 'POST', `/trips/${id}/expenses`, {
    date: '2026-12-21', title: 'Hotel Alfama', category: 'lodging', amount: 900, currency: 'EUR', paidBy: 'u1',
    split: [{ sub: 'u1', amount: 300 }, { sub: 'u2', amount: 300 }, { sub: 'u3', amount: 300 }],
  });
  await call(bruno, 'POST', `/trips/${id}/expenses`, {
    date: '2026-12-22', title: 'Jantar', category: 'food', amount: 100, currency: 'EUR', paidBy: 'u2',
    split: [{ sub: 'u1', amount: 33.33 }, { sub: 'u2', amount: 33.33 }, { sub: 'u3', amount: 33.34 }],
  });
  await call(ana, 'POST', `/trips/${id}/expenses`, {
    date: '2026-12-30', title: 'Apartamento Paris', category: 'lodging', amount: 1800, currency: 'EUR', paidBy: 'u1',
    split: [{ sub: 'u1', amount: 600 }, { sub: 'u2', amount: 600 }, { sub: 'u3', amount: 600 }],
  });
  await call(ana, 'POST', `/trips/${id}/checklists`, {
    title: 'Antes de viajar', owner: null,
    items: [{ text: 'Passaporte', done: true }, { text: 'Seguro viagem', done: false }, { text: 'Adaptador de tomada', done: false }],
  });
  return { tripId: id, created: true };
}
