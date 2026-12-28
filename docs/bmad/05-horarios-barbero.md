# Alta de cuentas y horarios de atención

## Configuración

Aplicar supabase/barber-hours.sql una vez después de barber-directory.sql y antes del deploy. El horario inicial de todos los profesionales coincide con el del local.

Configurar AUTH_URL con el origen de producción. Permitir https://www.sublimestudiosalta.com.ar/login/activar en Supabase Auth. En la plantilla Invite user usar el enlace siguiente.

```html
<a href="{{ .RedirectTo }}#token_hash={{ .TokenHash }}">Crear contraseña</a>
```

## Criterios de aceptación

- Solo ADMIN puede invitar desde /admin/accesos mediante POST /api/admin/access/invite con email. El correo sale por Supabase Auth y requiere un remitente configurado para destinatarios externos. Se vincula la cuenta verificada en un segundo paso.
- Solo BARBER activo puede consultar o guardar su semana en /barbero. GET y PUT /api/barber/hours usan la sesión. PUT recibe únicamente week, una lista de lunes a domingo. La función SQL resuelve el perfil vinculado en cada operación.
- Cada día admite null para heredar, [] para cerrar o hasta dos franjas ordenadas con from y to en formato HH:mm. Cada franja dura al menos 45 minutos. Los horarios pertenecen al perfil y se conservan al revocar su acceso.
- El horario efectivo corresponde a la intersección con la apertura del local para la fecha, incluidas excepciones. Cada franja inicia una grilla independiente de turnos completos de 45 minutos. Un cierre del local tiene prioridad.
- Los cambios preservan turnos existentes y permiten cancelarlos o editar datos de contacto. Las reservas nuevas, reprogramaciones y reactivaciones respetan los horarios en la API y en PostgreSQL.

## Pruebas

Ejecutar npm test, npm run lint, npm run build y npx playwright test --workers=1. Las pruebas de navegador usan Supabase simulado. Tras el deploy validar la entrega de una invitación a una cuenta autorizada.
