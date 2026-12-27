# Arquitectura y contrato HTTP

Next.js App Router expone JSON. La landing usa React DayPicker y el panel usa FullCalendar. Las fechas se transportan como YYYY-MM-DD y las horas locales como HH:mm. PostgreSQL en Supabase es la fuente de disponibilidad.

| Ruta | Operación |
|---|---|
| GET /api/products y /api/services | Arrays de registros activos |
| GET /api/availability?service_id=UUID&barber_id=UUID&date=YYYY-MM-DD | Objeto con slots disponibles por profesional |
| POST /api/bookings | service_id, barber_id, date, time, name, email, whatsapp. Devuelve 201 con id y emailSent. Si el horario está ocupado devuelve 409. |
| /api/admin/{bookings,barbers,products,days} | GET lista, POST alta. Para PATCH con los campos completos y DELETE agregar /{id}. |
| /api/admin/services | GET Corte y PATCH /{id} para editar el precio |
| GET /api/admin/clients | Clientes registrados al reservar |
| /api/auth/* | NextAuth Credentials valida con Supabase Auth. La sesión JWT vence como máximo en una hora. |

Los tipos compartidos están en lib/types.ts. La API responde con error en español ante fallos. Cada operación administrativa vuelve a consultar el rol. RLS limita el acceso directo del cliente y la clave service_role vive en el servidor.

La reserva toma la duración del servicio en la base. Los rangos semiabiertos permiten dos turnos consecutivos. Una restricción de exclusión impide la superposición de confirmados. Un bloqueo transaccional por fecha coordina cambios de jornada y reservas. Resend se invoca después de guardar, por lo que una falla de correo deja el turno confirmado.

## Puesta en marcha
1. Instalar con npm ci y copiar .env.example a .env.local. Completar claves de Supabase, AUTH_SECRET aleatorio, AUTH_URL del entorno, RESEND_API_KEY, EMAIL_FROM verificado y NEXT_PUBLIC_WHATSAPP_NUMBER internacional con código de país.
2. En un proyecto Supabase nuevo ejecutar una vez supabase/roles.sql, supabase/products.sql, supabase/agenda.sql y supabase/multibarber.sql, en ese orden. En una instalación con la agenda anterior ejecutar únicamente supabase/multibarber.sql.
3. Aplicar supabase/barber-access.sql después de multibarber.sql para habilitar los accesos individuales. Crear el usuario administrador en Auth, verificarlo y ejecutar el UPDATE comentado al final de roles.sql con su UUID.
4. Configurar CLOUDINARY_URL en el entorno del servidor. Iniciar con npm run dev. Ingresar en /login y revisar precios y horarios en /admin.
5. Antes de publicar, probar dos reservas simultáneas en conexiones independientes, entrega de correo y revocación de rol con una cuenta de prueba.

## Fotos de productos
En Productos, elegir una foto JPG, PNG o WebP de hasta 4 MiB. Al guardar, el panel envía multipart/form-data con product (JSON) e image (archivo) al POST o PATCH administrativo. El servidor valida el contenido, lo convierte a WebP y lo sube como imagen autenticada a Cloudinary. Un PATCH sin foto conserva la imagen. Enviar image_url vacío la quita.

La columna products.image_url guarda la ruta interna /api/products/images/{uuid}. Esa ruta devuelve la imagen y exige sesión administrativa para productos inactivos. Las referencias previas se conservan hasta reemplazarlas. La variable privada CLOUDINARY_URL incluye la clave y el secreto. Para probar el ciclo de carga con imágenes sintéticas en la cuenta configurada, ejecutar Playwright con TEST_CLOUDINARY=1.

## Recuperación de contraseña
En Supabase → Authentication → URL Configuration → Redirect URLs, permitir https://www.sublimestudiosalta.com.ar/login/restablecer y http://localhost:3001/login/restablecer. Agregar la URL local correspondiente si cambia el puerto. Mantener la plantilla de recuperación con {{ .ConfirmationURL }} y configurar SMTP en Supabase Auth para enviar a los administradores.

Desde /login/recuperar se solicita el correo. Abrir el último enlace en el mismo navegador y dispositivo para completar la verificación PKCE. Después de guardar la nueva contraseña, ingresar por /login.

## QA
Ejecutar npm test, npm run lint y npm run build. Después del build, ejecutar npx playwright test --workers=1 con Chrome instalado y los puertos 3281 y 3282 disponibles. Playwright inicia el servidor de producción local con credenciales ficticias y simula Supabase. Las pruebas de PostgreSQL usan PGlite con roles de prueba. La integración real requiere las variables y un proyecto Supabase configurado.
