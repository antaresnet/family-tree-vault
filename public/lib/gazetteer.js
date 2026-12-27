// Posición aproximada de ciudades frecuentes, para ver el mapa sin preguntar a ningún servicio externo.
// Solo se usa si coinciden el nombre Y la región que escribió la familia: hay muchas Valencias y muchas Méridas.
import { fold } from './model.js';

const VE = 'Venezuela', CO = 'Colombia', ES = 'España', US = 'Estados Unidos';
const CITIES = [
  ['Caracas', 'Distrito Capital', VE, 10.48, -66.9], ['La Guaira', 'La Guaira', VE, 10.6, -66.93], ['Los Teques', 'Miranda', VE, 10.34, -67.04],
  ['Maracaibo', 'Zulia', VE, 10.65, -71.64], ['San Francisco', 'Zulia', VE, 10.55, -71.64], ['Machiques', 'Zulia', VE, 10.06, -72.55], ['Villa del Rosario', 'Zulia', VE, 10.33, -72.31], ['Cabimas', 'Zulia', VE, 10.39, -71.45], ['Ciudad Ojeda', 'Zulia', VE, 10.2, -71.31],
  ['Valencia', 'Carabobo', VE, 10.17, -68], ['Puerto Cabello', 'Carabobo', VE, 10.47, -68.01], ['Maracay', 'Aragua', VE, 10.25, -67.6], ['La Victoria', 'Aragua', VE, 10.23, -67.33], ['Cagua', 'Aragua', VE, 10.19, -67.46],
  ['Barquisimeto', 'Lara', VE, 10.07, -69.35], ['Carora', 'Lara', VE, 10.17, -70.08], ['San Felipe', 'Yaracuy', VE, 10.34, -68.74], ['Coro', 'Falcón', VE, 11.4, -69.67], ['Punto Fijo', 'Falcón', VE, 11.7, -70.2],
  ['El Tigre', 'Anzoátegui', VE, 8.89, -64.25], ['Anaco', 'Anzoátegui', VE, 9.43, -64.46], ['Barcelona', 'Anzoátegui', VE, 10.13, -64.69], ['Puerto La Cruz', 'Anzoátegui', VE, 10.21, -64.63],
  ['Maturín', 'Monagas', VE, 9.75, -63.18], ['Cumaná', 'Sucre', VE, 10.46, -64.17], ['Carúpano', 'Sucre', VE, 10.67, -63.25], ['Porlamar', 'Nueva Esparta', VE, 10.96, -63.85],
  ['Ciudad Guayana', 'Bolívar', VE, 8.31, -62.71], ['Ciudad Bolívar', 'Bolívar', VE, 8.12, -63.55], ['Tucupita', 'Delta Amacuro', VE, 9.06, -62.05], ['Puerto Ayacucho', 'Amazonas', VE, 5.66, -67.62],
  ['San Cristóbal', 'Táchira', VE, 7.77, -72.23], ['Mérida', 'Mérida', VE, 8.6, -71.15], ['El Vigía', 'Mérida', VE, 8.62, -71.65], ['Trujillo', 'Trujillo', VE, 9.37, -70.43], ['Valera', 'Trujillo', VE, 9.32, -70.6],
  ['Barinas', 'Barinas', VE, 8.62, -70.21], ['Guanare', 'Portuguesa', VE, 9.04, -69.74], ['Acarigua', 'Portuguesa', VE, 9.56, -69.2], ['San Carlos', 'Cojedes', VE, 9.66, -68.58], ['San Juan de los Morros', 'Guárico', VE, 9.91, -67.35], ['Calabozo', 'Guárico', VE, 8.93, -67.43], ['San Fernando de Apure', 'Apure', VE, 7.89, -67.47],
  ['Panamá', 'Panamá', 'Panamá', 8.98, -79.52], ['Colón', 'Colón', 'Panamá', 9.36, -79.9], ['David', 'Chiriquí', 'Panamá', 8.43, -82.43],
  ['Bogotá', 'Cundinamarca', CO, 4.71, -74.07], ['Medellín', 'Antioquia', CO, 6.24, -75.58], ['Cali', 'Valle del Cauca', CO, 3.45, -76.53], ['Barranquilla', 'Atlántico', CO, 10.97, -74.8], ['Cartagena', 'Bolívar', CO, 10.39, -75.51], ['Cúcuta', 'Norte de Santander', CO, 7.89, -72.5], ['Riohacha', 'La Guajira', CO, 11.54, -72.91],
  ['San Juan', 'San Juan', 'Puerto Rico', 18.47, -66.11], ['Ponce', 'Ponce', 'Puerto Rico', 18.01, -66.61], ['Mayagüez', 'Mayagüez', 'Puerto Rico', 18.2, -67.14], ['Santo Domingo', 'Distrito Nacional', 'República Dominicana', 18.49, -69.93], ['La Habana', 'La Habana', 'Cuba', 23.11, -82.37],
  ['Miami', 'Florida', US, 25.76, -80.19], ['Orlando', 'Florida', US, 28.54, -81.38], ['Houston', 'Texas', US, 29.76, -95.37], ['Nueva York', 'Nueva York', US, 40.71, -74.01],
  ['Ciudad de México', 'Ciudad de México', 'México', 19.43, -99.13], ['Quito', 'Pichincha', 'Ecuador', -0.18, -78.47], ['Guayaquil', 'Guayas', 'Ecuador', -2.19, -79.89], ['Lima', 'Lima', 'Perú', -12.05, -77.04], ['Santiago', 'Región Metropolitana', 'Chile', -33.45, -70.67], ['Buenos Aires', 'Buenos Aires', 'Argentina', -34.6, -58.38],
  ['Madrid', 'Madrid', ES, 40.42, -3.7], ['Barcelona', 'Barcelona', ES, 41.39, 2.17], ['Valencia', 'Valencia', ES, 39.47, -0.38], ['Sevilla', 'Sevilla', ES, 37.39, -5.99], ['Las Palmas de Gran Canaria', 'Las Palmas', ES, 28.12, -15.43], ['Santa Cruz de Tenerife', 'Santa Cruz de Tenerife', ES, 28.47, -16.25],
  ['Lisboa', 'Lisboa', 'Portugal', 38.72, -9.14], ['Funchal', 'Madeira', 'Portugal', 32.65, -16.91], ['Roma', 'Lacio', 'Italia', 41.9, 12.5], ['Nápoles', 'Campania', 'Italia', 40.85, 14.27],
].map(([name, region, country, lat, lon]) => ({ key: fold(name), region, country, parts: [fold(region), fold(country)], lat, lon }));

/** { lat, lon, guessed } de un lugar guardado, o null si no se sabe con seguridad cuál es. */
export function pointOf(place) {
  if (!place) return null;
  if (place.lat != null && place.lon != null) return { lat: place.lat, lon: place.lon, guessed: false };
  const said = fold(place.region).replace(/\b(estado|edo\.?|provincia|departamento)\s+(de\s+)?/g, '').split(',').map((x) => x.trim()).filter(Boolean);
  const named = CITIES.filter((c) => c.key === fold(place.name).trim());
  const fits = said.length ? named.filter((c) => said.every((part) => c.parts.includes(part))) : named;
  return fits.length === 1 ? { lat: fits[0].lat, lon: fits[0].lon, guessed: true } : null;
}
