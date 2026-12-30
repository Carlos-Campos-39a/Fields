// A fase da Lua numa data: conta média (mês sinódico a partir de uma lua nova conhecida). Erra no
// máximo por algumas horas, o que não se vê num desenho de 72px. Pura.

const MES_SINODICO = 29.530588853; // dias
const LUA_NOVA = Date.UTC(2000, 0, 6, 18, 14);
const DIA = 86_400_000;

/** 0 = nova, 0,25 = quarto crescente, 0,5 = cheia, 0,75 = quarto minguante. */
export function faseDaLua(data) {
  const dias = (data.getTime() - LUA_NOVA) / DIA;
  const volta = (dias / MES_SINODICO) % 1;
  return volta < 0 ? volta + 1 : volta;
}

const NOMES = ["Lua nova", "Lua crescente", "Quarto crescente", "Lua crescente", "Lua cheia", "Lua minguante", "Quarto minguante", "Lua minguante"];

export function nomeDaFase(fase) {
  return NOMES[Math.round(fase * 8) % 8];
}

/**
 * O contorno da parte iluminada num círculo de raio `r` centrado em (0,0), como se vê do hemisfério
 * SUL: a crescente acende pela esquerda, e a minguante apaga por ela.
 */
export function contornoIluminado(fase, r) {
  const crescente = fase < 0.5;
  const cosseno = Math.cos(2 * Math.PI * fase);
  const rx = Math.abs(cosseno) * r;
  // Limbo: de cima a baixo pelo lado aceso. Terminador: de volta, elíptico; numa foice ele passa
  // pelo mesmo lado, e numa lua gibosa, pelo outro.
  const limbo = crescente ? 0 : 1;
  const terminador = cosseno > 0 ? 1 - limbo : limbo;
  return `M0 ${-r}A${r} ${r} 0 0 ${limbo} 0 ${r}A${rx.toFixed(3)} ${r} 0 0 ${terminador} 0 ${-r}Z`;
}
