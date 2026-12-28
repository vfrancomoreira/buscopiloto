import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Contador diário gravado em disco, para que reiniciar o servidor não zere o limite.
export function createQuota(file, limit, today = () => new Date().toLocaleDateString('sv-SE')) {
  const read = () => {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (saved.day === today()) return saved.used;
    } catch (err) {
      // Arquivo corrompido não pode liberar gasto: só a ausência dele conta como zero.
      if (err.code !== 'ENOENT') return limit;
    }
    return 0;
  };
  return {
    remaining: () => Math.max(0, limit - read()),
    take() {
      const used = read();
      if (used >= limit) return false;
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ day: today(), used: used + 1 }));
      return true;
    },
  };
}
