-- HojeEuTreinei — seed de exercícios genéricos do sistema (user_id nulo).
-- Nenhum dado pessoal aqui: só um catálogo inicial comum de academia.
-- Idempotente: rodar de novo não duplica (índice único parcial por nome).

insert into public.exercises (name, muscle_group, equipment, load_type, is_unilateral)
values
  -- Peito / empurrar
  ('Supino reto com barra', 'peito', 'barra', 'external', false),
  ('Supino reto com halteres', 'peito', 'halteres', 'external', false),
  ('Supino inclinado com halteres', 'peito', 'halteres', 'external', false),
  ('Crucifixo na máquina', 'peito', 'máquina', 'external', false),
  ('Flexão de braço', 'peito', 'peso corporal', 'bodyweight', false),
  -- Ombros
  ('Desenvolvimento com halteres', 'ombros', 'halteres', 'external', false),
  ('Elevação lateral', 'ombros', 'halteres', 'external', false),
  ('Face pull', 'ombros', 'cabo', 'external', false),
  ('Crucifixo inverso', 'ombros', 'máquina', 'external', false),
  -- Costas / puxar
  ('Puxada frontal', 'costas', 'cabo', 'external', false),
  ('Remada baixa', 'costas', 'cabo', 'external', false),
  ('Remada cavalinho', 'costas', 'barra', 'external', false),
  ('Remada unilateral com halter', 'costas', 'halter', 'external', true),
  ('Barra fixa', 'costas', 'peso corporal', 'bodyweight', false),
  -- Bíceps e tríceps
  ('Rosca inclinada com halteres', 'bíceps', 'halteres', 'external', false),
  ('Rosca martelo', 'bíceps', 'halteres', 'external', false),
  ('Rosca no cabo', 'bíceps', 'cabo', 'external', false),
  ('Tríceps na corda', 'tríceps', 'cabo', 'external', false),
  ('Tríceps francês na corda', 'tríceps', 'cabo', 'external', false),
  -- Pernas
  ('Agachamento goblet', 'pernas', 'halter', 'external', false),
  ('Agachamento no Smith', 'pernas', 'Smith', 'external', false),
  ('Leg press', 'pernas', 'máquina', 'external', false),
  ('Hack squat', 'pernas', 'máquina', 'external', false),
  ('Levantamento terra romeno', 'posterior', 'barra', 'external', false),
  ('Cadeira extensora', 'quadríceps', 'máquina', 'external', false),
  ('Mesa flexora', 'posterior', 'máquina', 'external', false),
  ('Cadeira flexora', 'posterior', 'máquina', 'external', false),
  ('Afundo búlgaro', 'pernas', 'halteres', 'external', true),
  ('Elevação pélvica', 'glúteos', 'barra', 'external', false),
  -- Panturrilha e core
  ('Panturrilha em pé', 'panturrilha', 'máquina', 'external', false),
  ('Panturrilha sentado', 'panturrilha', 'máquina', 'external', false),
  ('Abdominal no cabo', 'core', 'cabo', 'external', false),
  ('Prancha', 'core', 'peso corporal', 'duration', false)
on conflict (name_normalized) where user_id is null do nothing;
