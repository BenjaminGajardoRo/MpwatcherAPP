-- Con la base en frío la búsqueda inicial puede pasar los 8 s que PostgREST impone también a la clave de servicio.
-- PostgREST aplica este valor antes de ejecutar la función.
alter function public.match_profile(uuid) set statement_timeout = '55s';
alter function public.radar_data(uuid, text[]) set statement_timeout = '55s';
