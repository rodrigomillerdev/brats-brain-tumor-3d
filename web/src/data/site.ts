/** Dados do produto e do autor usados no cabeçalho, rodapé e links externos. */
export const SITE = {
  nome: "BraTS Project",
  slogan: "Tumor cerebral em 3D · Jupyter Notebook",
  autor: "Rodrigo Miller",
  /** perfil do GitHub do autor — ajuste para o seu usuário */
  github: "https://github.com/rodrigomillerdev",
} as const;

export const NAV = [
  { href: "#projeto", label: "O projeto" },
  { href: "#laboratorio", label: "Visualizador" },
  { href: "#estudio", label: "Laboratório 3D" },
  { href: "#metodo", label: "Método" },
] as const;
