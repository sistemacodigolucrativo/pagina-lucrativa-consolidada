import { describe, expect, it } from "vitest";
import { resolvePublicAffiliateDisplayName } from "./db";

describe("public affiliate banner identity", () => {
  it.each([
    ["Administrador Marcelo Souza", "marcelo-souza", "Marcelo Souza"],
    ["Marcelo Souza (Administrador)", "marcelo-souza", "Marcelo Souza"],
    ["ADMINISTRADOR: Marcelo Souza", "marcelo-souza", "Marcelo Souza"],
    ["Administradora — Maria Silva", "maria-silva", "Maria Silva"],
    ["Administrador Código Lucrativo", "marcelo-souza", "Marcelo Souza"],
    ["Administrador", "marcelo-souza", "Marcelo Souza"],
    [null, "administrador-marcelo-souza", "Marcelo Souza"],
    [null, "administrador", "Perfil público"],
    ["João da Silva", "joao-da-silva", "João da Silva"],
    ["Membro Código Lucrativo", "maria-silva", "Maria Silva"],
  ])("uses only the public name for %s (%s)", (name, slug, expected) => {
    expect(resolvePublicAffiliateDisplayName(name, slug!)).toBe(expected);
  });
});
