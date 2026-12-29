-- v2_11: Branding Aesthetic Studio, limpieza de valores visibles y mojibake (idempotente).
-- Configuracion externa aplicada via Management API en proyecto kptynmsmelbvonxavmau:
--   auth.site_url = https://aesthetic-studio-pc.vercel.app
--   auth.uri_allow_list incluye https://aesthetic-studio-pc.vercel.app/**, panel-five-ecru.vercel.app/**,
--   estudio-unas.pages.dev/**, aestheticstudio.pages.dev/**, estudiounas://auth-callback y estudiounas://**

UPDATE public.apps
SET sponsor_rubro = 'Estética y bienestar',
    updated_at = now()
WHERE lower(btrim(sponsor_rubro)) = lower('Estudio de uñas');

UPDATE public.apps
SET referral_share_text = 'Probá mi estudio con este código y sumamos días de membresía cuando se active: {code} {link}',
    updated_at = now()
WHERE referral_share_text LIKE '%ProbÃ%' OR referral_share_text LIKE '%cÃ³digo%';

UPDATE public.apps
SET service_message_template = 'Hola {cliente}! Hace tiempo no te veo ✨ ¿Querés reservar tu próximo turno? {link}',
    updated_at = now()
WHERE service_message_template LIKE '%Ã%' OR service_message_template LIKE '%Â%';
