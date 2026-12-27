-- Árbol en D1. Cada persona, documento, lugar… es una fila con su JSON, igual que en data/.
-- Se puede aplicar las veces que haga falta: solo crea lo que no existe.
CREATE TABLE IF NOT EXISTS items (n INTEGER PRIMARY KEY AUTOINCREMENT, collection TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, at TEXT NOT NULL, who TEXT NOT NULL, UNIQUE (collection, id));
-- Título, persona central y, con almohadilla delante, lo que solo ve quien administra: #version, #cap (lo máximo que puede la familia), #vigia (lo que vio el vigía en su última ronda) y #seen:… (lo último que ha revisado del registro).
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- Lo que manda la familia y espera revisión.
CREATE TABLE IF NOT EXISTS aportes (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, at TEXT NOT NULL, email TEXT NOT NULL, json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'nuevo', closed_at TEXT);
CREATE INDEX IF NOT EXISTS aportes_email ON aportes (email);
-- Los correos invitados: quién es cada uno en el árbol y qué puede hacer. Quien no tiene fila aquí no pasa.
-- person: NULL si aún no lo ha dicho, '' si no está en la lista. first_at y last_at: '' mientras no haya entrado.
CREATE TABLE IF NOT EXISTS members (email TEXT PRIMARY KEY, person TEXT, level TEXT NOT NULL DEFAULT 'editar', first_at TEXT NOT NULL, last_at TEXT NOT NULL);
-- Quien pide entrar desde la portada sin estar invitado. Una fila por correo; no se borra. status: 'nueva', 'aprobada' o 'rechazada'. times: veces que lo ha pedido.
CREATE TABLE IF NOT EXISTS requests (email TEXT PRIMARY KEY, name TEXT NOT NULL, about TEXT NOT NULL, first_at TEXT NOT NULL, last_at TEXT NOT NULL, times INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'nueva', closed_at TEXT);
-- Registro: cada cambio con lo que había y lo que quedó, y cada error. Los cambios de un mismo guardado comparten tx.
CREATE TABLE IF NOT EXISTS log (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL, person TEXT, tx TEXT NOT NULL, kind TEXT NOT NULL, collection TEXT, id TEXT, before TEXT, after TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS log_tx ON log (tx);
CREATE INDEX IF NOT EXISTS log_email ON log (email, at);
CREATE INDEX IF NOT EXISTS log_item ON log (collection, id);
-- Al registro solo se le añade: ni el propio programa puede cambiarlo o borrarlo.
CREATE TRIGGER IF NOT EXISTS log_fijo BEFORE UPDATE ON log BEGIN SELECT RAISE(ABORT, 'El registro no se puede cambiar'); END;
CREATE TRIGGER IF NOT EXISTS log_completo BEFORE DELETE ON log BEGIN SELECT RAISE(ABORT, 'El registro no se puede borrar'); END;
