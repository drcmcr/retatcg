# Pruebas de navegador

Cinco flujos clave con Playwright, en un teléfono simulado (Pixel 7):

1. `inscribirse.spec.ts`: abrir un torneo, aceptar las reglas e inscribirse.
2. `mesa.spec.ts`: "Estoy en la mesa", reportar 1-0 y que el rival confirme.
3. `staff.spec.ts`: el Panel muestra la mesa pendiente, se activa al confirmar y cierra el torneo.
4. `crear.spec.ts`: crear un torneo en 6 pasos y publicarlo.
5. `fluidez.spec.ts`: el laboratorio de animaciones con el procesador 6 veces más lento (teléfono barato): el 95 % de los cuadros a tiempo, solo tirones sueltos, y con "reducir movimiento" nada se anima.

Corren **solo** contra el entorno de pruebas `reta-pruebas` (`dymzkzsayoqwxljzccpz`). Si la URL apunta a producción, se detienen antes de tocar nada.

## Cómo corren

GitHub Actions las lanza sola cuando Vercel termina una vista previa (aviso `vercel.deployment.success`; las vistas previas ya usan `reta-pruebas`). También se pueden lanzar a mano desde Actions → CI → Run workflow, con la URL de la vista previa. Necesita dos secretos del repositorio:

- `E2E_SUPABASE_SECRET_KEY`: llave secreta de `reta-pruebas` (Supabase → Project Settings → API Keys). Solo de pruebas, nunca la de producción.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: Vercel → proyecto → Settings → Deployment Protection → Protection Bypass for Automation.

Cada corrida crea o reutiliza cuatro cuentas de prueba (`e2e_org`, `e2e_p1`, `e2e_p2`, `e2e_p3`), les pone una contraseña nueva y cancela los torneos que creó.

A mano, con las mismas variables:

```sh
E2E_BASE_URL=https://<vista-previa>.vercel.app E2E_SUPABASE_SECRET_KEY=... npx playwright test -c e2e/playwright.config.ts
```
