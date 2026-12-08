# Modo completo (opcional, para más adelante)

> La versión actual funciona sin registros (ver README). Esta guía solo hace falta si algún día quieres seguimiento 24 h con el ordenador apagado y análisis de holders y vetos. Además de seguirla, habría que volver a conectar la web a Supabase.

Unos 20–30 minutos, una sola vez. Todo es gratis y ningún servicio pide tarjeta.
Guarda las claves que vayas copiando en un sitio privado (un gestor de contraseñas o una nota privada). **No las pegues en ningún chat.**

## 1. Supabase (base de datos y login)

1. Entra en [supabase.com](https://supabase.com) y regístrate con tu cuenta de GitHub.
2. **New project**. Nombre: `memecoin-tracker`. Región: *Central EU (Frankfurt)*. Inventa una **contraseña de base de datos** y guárdala.
3. Cuando termine de crearse, ve a **Project Settings → General** y copia el **Project ID** (unas 20 letras).
4. **Project Settings → API Keys**: copia la **Project URL** (`https://xxxx.supabase.co`) y la clave pública (*publishable* o *anon*).
5. Tu avatar (arriba a la derecha) **→ Account preferences → Access Tokens → Generate new token**. Nombre: `github`. Copia el token.
6. **Authentication → Sign In / Providers**: desactiva **Allow new users to sign up** (así nadie más puede crear cuenta).
7. **Authentication → Users → Add user → Create new user**: tu email y una contraseña para entrar en la app. Marca *Auto Confirm User*.

## 2. Helius (datos de Solana)

1. Entra en [helius.dev](https://www.helius.dev) y regístrate (plan **Free**).
2. En el panel, copia tu **API key**.

## 3. GitHub (claves para desplegar)

Primero inventa una **contraseña del seguimiento automático**: 30 o más letras y números al azar (puedes usar el generador de contraseñas de tu navegador). Sirve para que solo tu base de datos pueda despertar el seguimiento. Guárdala, la usarás dos veces.

En el repositorio `memecoin-tracker`: **Settings → Secrets and variables → Actions → New repository secret**. Crea estos cinco:

| Nombre | Valor |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | El token del paso 1.5 |
| `SUPABASE_DB_PASSWORD` | La contraseña de base de datos del paso 1.2 |
| `SUPABASE_PROJECT_REF` | El Project ID del paso 1.3 |
| `HELIUS_API_KEY` | La API key de Helius |
| `CRON_SECRET` | La contraseña del seguimiento automático que acabas de inventar |

Después: pestaña **Actions → Desplegar Supabase → Run workflow**. Tarda 1–2 minutos y debe terminar en verde.

## 4. Dueño y seguimiento automático

En Supabase: **SQL Editor → New query**. Pega esto, cambia los tres valores entre comillas y pulsa **Run**:

```sql
-- Tu email (el mismo del paso 1.7): solo esta cuenta podrá ver la app.
insert into public.app_owner (email) values ('tu-email@ejemplo.com');

-- La Project URL del paso 1.4 (sin barra al final).
select vault.create_secret('https://xxxx.supabase.co', 'project_url');

-- La contraseña del seguimiento automático (la misma que CRON_SECRET en GitHub).
select vault.create_secret('LA-CONTRASEÑA-DEL-SEGUIMIENTO', 'cron_secret');
```

Desde ese momento, la base de datos despierta el seguimiento cada minuto, aunque tengas el ordenador apagado.

## 5. Vercel (la web)

1. Entra en [vercel.com](https://vercel.com) y regístrate con GitHub (plan **Hobby**).
2. **Add New → Project**, elige `memecoin-tracker` (si no aparece, pulsa *Adjust GitHub App Permissions* y dale acceso a ese repositorio).
3. Antes de desplegar, abre **Environment Variables** y añade:
   - `VITE_SUPABASE_URL` = la Project URL del paso 1.4
   - `VITE_SUPABASE_ANON_KEY` = la clave pública del paso 1.4
4. **Deploy**. Al terminar tendrás una dirección tipo `memecoin-tracker-xxxx.vercel.app`.

## 6. Probar

Abre la dirección de Vercel, entra con el email y la contraseña del paso 1.7, pega el contrato de una memecoin y pulsa **Analizar**.

En la ficha verás el panel **Práctica**: empiezas con 2 SOL ficticios (se cambia en la pestaña Práctica → Reiniciar la cuenta). Unos minutos después, el historial de fotos de la ficha debería empezar a crecer solo: eso confirma que el seguimiento automático funciona.

Si algo falla, copia el mensaje de error (no las claves) y pásaselo a Claude.
