-- Peso e medidas: lado direito/esquerdo nos membros.
--
-- Braço, coxa e panturrilha passam a ter tipos próprios por lado
-- (arm_right/arm_left, thigh_right/thigh_left, calf_right/calf_left)
-- para acompanhar a proporção entre os dois lados do corpo. Os tipos
-- antigos sem lado (arm, thigh, calf) continuam aceitos: registros
-- legados ficam como estão, sem lado inventado. O índice único da
-- 0004 (user_id, measurement_type, local_date) já separa os lados,
-- porque cada lado é um measurement_type distinto. A constraint de
-- unidade não muda: tudo que não é peso/gordura continua em cm.
--
-- Aplicar ANTES de publicar o front novo: ele grava os tipos com
-- lado, que o check antigo rejeitaria.

alter table public.body_measurements
  drop constraint if exists body_measurements_measurement_type_check;

alter table public.body_measurements
  add constraint body_measurements_measurement_type_check
  check (measurement_type in (
    'weight', 'body_fat',
    'arm', 'arm_right', 'arm_left',
    'chest', 'waist', 'hip',
    'thigh', 'thigh_right', 'thigh_left',
    'calf', 'calf_right', 'calf_left',
    'neck'
  ));
