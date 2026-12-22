# Sublime Studio · PRD y criterios de aceptación

## Objetivo
Una persona puede conseguir un turno para las fiestas desde el celular y recibir la confirmación sin registrarse. El responsable del local controla la agenda y publica la oferta desde /admin.

## Historias de la primera entrega

| Historia | Criterio de aceptación |
|---|---|
| RES-1 · Elegir un turno | Desde el hero se abre un calendario en español. El cliente ve el precio y la duración del servicio y solo horarios futuros que entran completos en la jornada. |
| RES-2 · Confirmar | Se exigen nombre, email y WhatsApp. Al confirmar se muestra el código de reserva y se informa si se pudo enviar el mail. Ante un conflicto se actualizan las opciones y se conservan los datos. |
| ADM-1 · Ingresar | Se verifica el rol ADMIN en el servidor. Un visitante llega al login y recibe acceso denegado si llama la API privada directamente. |
| ADM-2 · Operar | El administrador puede crear, consultar, editar, cancelar o borrar turnos y revisar la agenda por calendario. Cancelar libera el horario. |
| ADM-3 · Preparar fiestas | Puede dar de alta servicios con precio y duración y abrir, cerrar o acortar una jornada por fecha. Si hay turnos afectados se rechaza la modificación hasta reprogramarlos. |
| CAT-1 · Vender por consulta | Remeras y perfumes aparecen debajo del hero. Cada artículo activo muestra precio y permite consultar por WhatsApp. El administrador puede editar su descripción, foto por URL, categoría y visibilidad o eliminarlo. |

## Decisiones a validar con el local
Una sola agenda compartida, moneda ARS, zona America/Argentina/Buenos_Aires. Horario inicial de martes a sábado de 10 a 20, con inicios cada 30 minutos desde la apertura. El local debe revisar los servicios, importes de ejemplo y excepciones de diciembre y enero antes de habilitar reservas. Las imágenes de categoría son ilustrativas. La venta se coordina por WhatsApp.
