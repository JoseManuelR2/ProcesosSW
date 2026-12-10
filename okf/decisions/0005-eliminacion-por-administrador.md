---
type: Decision
title: "Cuenta eliminada por el administrador no se reactiva"
description: "Solo la auto-baja permite reactivar la cuenta; la baja del administrador es definitiva."
resource: repo://servidor/modelo.js
tags: [usuarios, eliminacion, oauth, seguridad]
module: servidor
generated: { by: human:josep, at: 2026-12-10T00:00:00Z }
status: accepted
stale_after: 2027-06-10
---

# Decisión (D-0005)

Origen: issue [#33](https://github.com/JoseManuelR2/ProcesosSW/issues/33).

Una cuenta eliminada por su titular puede reactivarse al volver a registrarse o
entrar con Google. Una cuenta eliminada por el administrador no puede reactivarse
por ninguno de esos caminos.

Para distinguirlas, `eliminarUsuario` guarda `eliminadoPor` (`usuario` o
`administrador`). OAuth responde 403 con «Esta cuenta ha sido eliminada por el
administrador» y el registro devuelve la misma respuesta neutra que una cuenta ya
existente.

Estado: aceptada en la issue #33; implementada en el PR #40 (`fix/cuenta-eliminada-admin`).
