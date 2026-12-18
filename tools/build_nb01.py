"""Gera notebooks/01_rm_nifti_dicom_topografia_3d.ipynb.

Mantemos o notebook como uma lista de pares (markdown, código) neste script
para que o diff no git seja legível. Rode:  python tools/build_nb01.py
"""
from pathlib import Path

import nbformat as nbf

RAIZ = Path(__file__).resolve().parents[1]
SAIDA = RAIZ / "notebooks" / "01_rm_nifti_dicom_topografia_3d.ipynb"

celulas: list[tuple[str, str]] = []


def md(texto: str) -> None:
    celulas.append(("md", texto.strip("\n")))


def code(texto: str) -> None:
    celulas.append(("code", texto.strip("\n")))


# ---------------------------------------------------------------------------
md(r"""
# Projeto 1 — RM NIfTI & DICOM: filtros clínicos, mapa de divergência e cortes 3D

**Portfólio BioMed Visão · Notebook 01/07**

Este notebook pega um volume real de Ressonância Magnética de **glioma** — o **BraTS 2020**
(Kaggle `awsaf49/brats20-dataset-training-validation`, FLAIR + segmentação manual), com um
**fantoma sintético reprodutível** como fallback — corrige e normaliza o sinal, aplica uma bateria de
filtros clínicos e mede, voxel a voxel, **onde esses filtros discordam entre si**. O resultado
alimenta o visualizador Three.js/WebGL do site (`web/`), com cortes ortogonais, plano oblíquo,
*windowing* e troca de filtro e pseudo-cor ao vivo.

| Etapa | Técnicas |
|---|---|
| Ingestão | NIfTI (`nibabel`), DICOM (`pydicom`, ida e volta), fantoma 3D com ruído Rician e campo de viés |
| Correção | **N4ITK** (`SimpleITK`), normalização robusta por percentis só dentro do cérebro |
| Realce / ruído | **Non-Local Means**, **Perona-Malik**, **CLAHE 3D** |
| Bordas / textura | **Canny**, **Sobel**, **Scharr**, **LoG**, **LBP** |
| Análise original | **Mapa de divergência entre filtros** + correlação de Spearman entre filtros |
| Cor | Pseudo-cores clínicas com auditoria de luminância perceptual (CIELAB L\*) |
| Exportação | `web/public/data/p01/manifest.json` + volumes `uint8` |

> ⚠️ **Uso educacional e de pesquisa.** Nenhuma saída deste notebook serve para diagnóstico.

### Sumário
1. Configuração do ambiente
2. Fonte de dados (Kaggle BraTS, NIfTI local, DICOM ou fantoma)
3. Ingestão DICOM: escrever e ler uma série
4. Máscara cerebral e normalização sem vazamento de *outliers*
5. Correção de campo de viés (N4ITK)
6. Redução de ruído: Non-Local Means e Perona-Malik
7. Realce de contraste: CLAHE 3D
8. Bordas e textura: Sobel, Scharr, LoG, Canny, LBP
9. Métricas do domínio
10. Mapa de divergência entre filtros
11. Pseudo-cores clínicas e viés perceptual
12. Cortes ortogonais e oblíquos
13. Exportação para o site
14. Vieses, limitações e próximos passos
15. Estúdio 3D interativo
""")

# ---------------------------------------------------------------------------
md(r"""
## 1. Configuração do ambiente

**O que faz:** importa as bibliotecas, fixa a semente (`SEED = 42`) e cria as pastas de saída.
Bibliotecas opcionais (`SimpleITK`, `nibabel`, `pydicom`) são importadas com proteção: se faltar
alguma, o notebook avisa e usa uma alternativa mais simples em vez de quebrar.

**Por que:** reprodutibilidade (mesma semente → mesmo fantoma, mesmo ruído, mesmas métricas) e
portabilidade (o notebook precisa rodar numa máquina sem GPU e sem internet).

**Resultado esperado:** uma tabela com as versões das bibliotecas e os caminhos usados.
""")
code(r"""
from __future__ import annotations

import json
import os
import time
import warnings
from datetime import datetime, timezone
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy import ndimage as ndi
from scipy import stats

import skimage
from skimage import color, exposure, feature, filters, restoration

warnings.filterwarnings("ignore", category=UserWarning)

# --- Semente global: toda aleatoriedade do notebook sai daqui ---------------
SEED = 42
np.random.seed(SEED)
rng = np.random.default_rng(SEED)


def importar_opcional(nome: str):
    # Importa um módulo opcional; devolve None se não estiver instalado.
    try:
        return __import__(nome)
    except ImportError:
        print(f"[aviso] '{nome}' não instalado; será usado um caminho alternativo.")
        return None


sitk = importar_opcional("SimpleITK")
nib = importar_opcional("nibabel")
pydicom = importar_opcional("pydicom")

# --- Pastas: funciona tanto rodando de notebooks/ quanto da raiz ------------
RAIZ = Path.cwd().parent if Path.cwd().name == "notebooks" else Path.cwd()
DIR_RAW = RAIZ / "data" / "raw"
DIR_PROC = RAIZ / "data" / "processed" / "p01"
DIR_ART = RAIZ / "artifacts" / "p01"
DIR_WEB = RAIZ / "web" / "public" / "data" / "p01"
for pasta in (DIR_RAW, DIR_PROC, DIR_ART, DIR_WEB):
    pasta.mkdir(parents=True, exist_ok=True)

# --- Estilo de figura sóbrio, consistente com o site ------------------------
plt.rcParams.update({
    "figure.dpi": 110, "savefig.dpi": 150, "figure.facecolor": "white",
    "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "grid.alpha": 0.25, "font.size": 10,
})

pd.DataFrame({
    "item": ["numpy", "scipy", "scikit-image", "SimpleITK", "nibabel", "pydicom", "raiz"],
    "valor": [np.__version__, __import__("scipy").__version__, skimage.__version__,
              sitk.Version_VersionString() if sitk else "—",
              nib.__version__ if nib else "—", pydicom.__version__ if pydicom else "—", RAIZ.name],
})
""")

# ---------------------------------------------------------------------------
md(r"""
## 2. Fonte de dados

**Dataset principal:** [BraTS 2020 — `awsaf49/brats20-dataset-training-validation`](https://www.kaggle.com/datasets/awsaf49/brats20-dataset-training-validation)
(369 casos de treino com segmentação manual de glioma + 125 de validação; FLAIR, T1, T1ce e T2 em
NIfTI, 240 × 240 × 155 voxels de 1 mm³, já co-registrados e *skull-stripped*).

**O que faz:** localiza o caso `CASO_BRATS` (padrão `BraTS20_Training_001`), nesta ordem:

1. `CAMINHO_NIFTI_LOCAL` — uma pasta de caso que você indicar;
2. **cache do `kagglehub`** (`~/.cache/kagglehub/...`) — se o dataset já foi baixado, não baixa de novo;
3. `kagglehub.dataset_download(...)` — baixa os ≈ 4 GB (exige `~/.kaggle/kaggle.json`);
4. **fantoma sintético** — só se nada acima funcionar: cérebro 3D com tumor, **ruído Rician**,
   **campo de viés** e voxels "quentes" de artefato.

Do caso, usa o **FLAIR** (onde edema e tumor aparecem hiperintensos) e a **segmentação**, remapeada
para a tabela de rótulos do notebook: BraTS `2` → edema, `4` → tumor realçante, `1` → necrose.

**Por que o FLAIR:** é a sequência de triagem para lesões com edema e a que mais se beneficia de
correção de viés e realce de contraste — o assunto deste notebook.

**Resultado esperado:** `vol` (float32, ordem `z, y, x`), `rotulos` (uint8), `spacing` em mm e
a descrição da fonte em `FONTE`.
""")
code(r"""
# ===== Configuração da fonte (edite aqui) ==================================
USAR_KAGGLE = os.environ.get("P01_USAR_KAGGLE", "1") == "1"   # "0" força o fantoma
KAGGLE_ID = "awsaf49/brats20-dataset-training-validation"
CASO_BRATS = os.environ.get("P01_CASO", "BraTS20_Training_001")
CAMINHO_NIFTI_LOCAL: str | None = os.environ.get("P01_NIFTI")   # pasta de um caso BraTS
DIR_DICOM_LOCAL: str | None = os.environ.get("P01_DICOM")        # pasta com uma série .dcm
FORMA_ALVO = (96, 128, 128)  # (z, y, x) — leve o bastante para WebGL em notebook/celular

# Rótulos usados no notebook inteiro (BraTS é remapeado para esta tabela)
ROTULOS = {0: "fundo", 1: "LCR", 2: "subst. cinzenta", 3: "subst. branca / cérebro",
           4: "edema", 5: "tumor realçante", 6: "necrose"}


def gerar_fantoma(forma=FORMA_ALVO, seed=SEED):
    # Fantoma cerebral 3D tipo FLAIR com verdade de referência.
    # Devolve (imagem, rotulos, campo_vies) — todos com a mesma forma (z, y, x).
    r = np.random.default_rng(seed)
    nz, ny, nx = forma
    z, y, x = np.meshgrid(np.linspace(-1, 1, nz), np.linspace(-1, 1, ny),
                          np.linspace(-1, 1, nx), indexing="ij")

    def ruido_suave(escala):
        campo = ndi.gaussian_filter(r.standard_normal(forma), escala)
        return campo / campo.std()

    # Cabeça = elipsoide; o córtex é uma faixa externa com "giros" vindos de ruído suave
    raio = (x / 0.80) ** 2 + (y / 0.92) ** 2 + (z / 0.86) ** 2
    cerebro = raio < 1.0
    giros = ruido_suave(3)
    rot = np.zeros(forma, np.uint8)
    rot[cerebro] = 3
    rot[cerebro & (raio + 0.07 * giros > 0.60)] = 2
    rot[cerebro & (raio + 0.04 * giros > 0.93)] = 1

    # Dois ventrículos laterais
    for dx in (-0.12, 0.12):
        vent = ((x - dx) / 0.075) ** 2 + ((y + 0.06) / 0.30) ** 2 + ((z - 0.05) / 0.20) ** 2 < 1
        rot[vent] = 1

    # Tumor irregular: edema > tumor realçante > necrose (distâncias deformadas por ruído)
    cz, cy, cx = 0.18, -0.22, 0.34
    dist = np.sqrt(((z - cz) / 0.9) ** 2 + (y - cy) ** 2 + (x - cx) ** 2) + 0.045 * ruido_suave(4)
    rot[cerebro & (dist < 0.31)] = 4
    rot[cerebro & (dist < 0.17)] = 5
    rot[cerebro & (dist < 0.085)] = 6

    # Intensidades médias tipo FLAIR (LCR escuro, edema brilhante) + textura fina do tecido
    media = np.array([0.0, 0.12, 0.55, 0.45, 0.88, 0.76, 0.32], np.float32)
    img = media[rot] + 0.025 * ruido_suave(1.2) * (rot > 0)
    img = ndi.gaussian_filter(img, 0.7)  # efeito de volume parcial

    # Campo de viés multiplicativo, suave (é o que o N4 deve remover)
    vies = np.exp(0.22 * (0.7 * x - 0.5 * y + 0.35 * z) + 0.10 * ruido_suave(18)).astype(np.float32)
    img = img * vies

    # Ruído Rician: módulo de um sinal complexo com ruído gaussiano nas duas partes
    sigma = 0.035
    img = np.sqrt((img + r.normal(0, sigma, forma)) ** 2 + r.normal(0, sigma, forma) ** 2)

    # Artefatos: 40 voxels "quentes" (fluxo/zíper) — servem para testar a normalização
    idx = tuple(r.integers(0, s, 40) for s in forma)
    img[idx] = r.uniform(3.0, 5.0, 40)
    return img.astype(np.float32), rot, vies


def reamostrar(vol, forma, ordem=1):
    # Reamostra para a forma-alvo (ordem 0 para rótulos, 1 para intensidade).
    fatores = [a / b for a, b in zip(forma, vol.shape)]
    return ndi.zoom(vol, fatores, order=ordem, grid_mode=True, mode="grid-constant")


def carregar_caso_brats(pasta):
    # Lê FLAIR + segmentação de um caso BraTS e remapeia os rótulos.
    pasta = Path(pasta)
    flair = next(pasta.glob("*flair.nii*"))
    seg = next(pasta.glob("*seg.nii*"), None)
    img_nii = nib.load(str(flair))
    # (x, y, z) → (z, y, x); y invertido para o polo anterior ficar no topo do corte axial
    img = np.asarray(img_nii.dataobj, dtype=np.float32).transpose(2, 1, 0)[:, ::-1, :]
    spacing = tuple(float(s) for s in img_nii.header.get_zooms()[::-1])
    rot = np.zeros(img.shape, np.uint8)
    rot[img > 0] = 3  # BraTS é skull-stripped: tudo > 0 é cérebro
    if seg is not None:
        s = np.asarray(nib.load(str(seg)).dataobj).transpose(2, 1, 0)[:, ::-1, :]
        rot[s == 2], rot[s == 4], rot[s == 1] = 4, 5, 6   # edema, realçante, necrose
    # Recorta a caixa do cérebro e reamostra
    zz, yy, xx = np.nonzero(img > 0)
    caixa = tuple(slice(a.min(), a.max() + 1) for a in (zz, yy, xx))
    img_c, rot_c = img[caixa], rot[caixa]
    novo_spacing = tuple(sp * a / b for sp, a, b in zip(spacing, img_c.shape, FORMA_ALVO))
    return reamostrar(img_c, FORMA_ALVO, 1), reamostrar(rot_c, FORMA_ALVO, 0), novo_spacing


def localizar_brats():
    # Devolve (pasta_do_dataset, pasta_do_caso, origem) ou None.
    if CAMINHO_NIFTI_LOCAL:
        caso = Path(CAMINHO_NIFTI_LOCAL).expanduser()
        return caso.parent, caso, "pasta local"
    cache = Path.home() / ".cache" / "kagglehub" / "datasets" / KAGGLE_ID / "versions"
    for versao in sorted(cache.glob("*"), reverse=True):
        caso = next((d for d in versao.rglob(CASO_BRATS) if d.is_dir()), None)
        if caso:
            return versao, caso, f"cache kagglehub (versão {versao.name})"
    if USAR_KAGGLE:
        import kagglehub
        base = Path(kagglehub.dataset_download(KAGGLE_ID))   # ≈ 4 GB na primeira vez
        caso = next(d for d in base.rglob(CASO_BRATS) if d.is_dir())
        return base, caso, "download kagglehub"
    return None


vies_real = None
DIR_DATASET = None
try:
    achado = localizar_brats() if nib else None
    if achado is None:
        raise FileNotFoundError("BraTS não encontrado (sem pasta local, cache ou download)")
    DIR_DATASET, pasta_caso, origem = achado
    vol, rotulos, spacing = carregar_caso_brats(pasta_caso)
    FONTE = f"BraTS2020 · {pasta_caso.name} ({origem})"
except Exception as erro:
    print(f"[fallback] {erro} → usando fantoma sintético (seed={SEED}).")
    vol, rotulos, vies_real = gerar_fantoma()
    spacing = (1.6, 1.5, 1.5)   # mm (z, y, x), anisotrópico de propósito
    FONTE = f"Fantoma sintético FLAIR-like (seed={SEED})"

EH_FANTOMA = vies_real is not None
print(f"Fonte: {FONTE}")
print(f"Forma (z,y,x): {vol.shape} · spacing (mm): {spacing} · faixa: [{vol.min():.3f}, {vol.max():.3f}]")
pd.Series({ROTULOS[k]: int((rotulos == k).sum()) for k in ROTULOS}, name="voxels").to_frame()
""")

# ---------------------------------------------------------------------------
md(r"""
### 2.1 Visão geral do dataset BraTS

**O que faz:**
1. Conta os casos de treino (com segmentação) e de validação (sem segmentação).
2. Mostra as **quatro sequências** do caso escolhido (FLAIR, T1, T1ce, T2) no corte com mais tumor,
   com o contorno da segmentação por cima.
3. Mede o **volume do tumor em mL** (edema, realçante e necrose) numa amostra fixa de 40 casos,
   em resolução original (1 mm³ = 0,001 mL).

**Por que:** antes de filtrar um caso, é preciso saber se ele é típico. Tumores do BraTS variam de
poucos a centenas de mililitros; um filtro que funciona num glioma grande pode falhar num pequeno.

**Resultado esperado:** uma grade 1 × 4 e um gráfico com a posição do caso escolhido na distribuição.
Se o notebook estiver no fantoma, esta célula apenas avisa e segue.
""")
code(r"""
SEQUENCIAS = ["flair", "t1", "t1ce", "t2"]


def ler_nifti(arquivo):
    # Mesmo reordenamento de eixos usado em carregar_caso_brats (z, y, x; anterior no topo).
    return np.asarray(nib.load(str(arquivo)).dataobj).transpose(2, 1, 0)[:, ::-1, :]


if DIR_DATASET is None:
    print("Rodando no fantoma: visão geral do BraTS indisponível.")
else:
    casos_treino = sorted(p.parent for p in DIR_DATASET.rglob("*_seg.nii*"))
    casos_valid = sorted(p.parent for p in DIR_DATASET.rglob("*Validation*/*/*_flair.nii*"))
    print(f"Pasta do dataset: {str(DIR_DATASET).replace(str(Path.home()), '~')}")   # sem expor a pasta pessoal
    print(f"Casos de treino (com segmentação): {len(casos_treino)} · validação (sem): {len(casos_valid)}")

    # --- 4 sequências do caso escolhido, no corte axial com mais tumor
    seg_full = ler_nifti(next(pasta_caso.glob("*seg.nii*")))
    z_max = int(np.argmax((seg_full > 0).sum(axis=(1, 2))))
    fig, ax = plt.subplots(1, 4, figsize=(15, 4))
    for a, seq in zip(ax, SEQUENCIAS):
        img = ler_nifti(next(pasta_caso.glob(f"*_{seq}.nii*")))[z_max]
        a.imshow(img, cmap="gray", vmax=np.percentile(img[img > 0], 99.5))
        a.contour(seg_full[z_max] > 0, levels=[0.5], colors="#ff6259", linewidths=0.8)
        a.set_title(f"{seq.upper()} · z={z_max}"); a.axis("off")
    fig.suptitle(f"{pasta_caso.name}: contorno = tumor inteiro (segmentação manual)", y=1.02)
    fig.tight_layout(); fig.savefig(DIR_ART / "02_sequencias_brats.png", bbox_inches="tight"); plt.show()

    # --- Volume do tumor (mL) numa amostra reprodutível de casos
    amostra_casos = sorted(rng.choice(casos_treino, size=min(40, len(casos_treino)), replace=False).tolist())
    if pasta_caso not in amostra_casos:
        amostra_casos.append(pasta_caso)
    linhas_vol = []
    for caso in amostra_casos:
        seg = np.asarray(nib.load(str(next(caso.glob("*seg.nii*")))).dataobj)
        linhas_vol.append({"caso": caso.name, "edema_ml": (seg == 2).sum() / 1000,
                           "realcante_ml": (seg == 4).sum() / 1000, "necrose_ml": (seg == 1).sum() / 1000})
    VOLUMES_TUMOR = pd.DataFrame(linhas_vol).set_index("caso")
    VOLUMES_TUMOR["total_ml"] = VOLUMES_TUMOR.sum(axis=1)
    display(VOLUMES_TUMOR.describe().loc[["mean", "50%", "min", "max"]].round(1))

    meu = VOLUMES_TUMOR.loc[pasta_caso.name, "total_ml"]
    percentil = stats.percentileofscore(VOLUMES_TUMOR["total_ml"], meu)
    fig, ax = plt.subplots(figsize=(9, 3))
    ax.hist(VOLUMES_TUMOR["total_ml"], bins=20, color="#338ced")
    ax.axvline(meu, color="#e76624", lw=2)
    ax.annotate(f"{pasta_caso.name}: {meu:.0f} mL (percentil {percentil:.0f})", (meu, ax.get_ylim()[1] * 0.9),
                xytext=(8, 0), textcoords="offset points", color="#333")
    ax.set_xlabel("volume do tumor inteiro (mL)"); ax.set_ylabel("casos")
    ax.set_title(f"Volume tumoral em {len(VOLUMES_TUMOR)} casos do BraTS 2020")
    fig.tight_layout(); fig.savefig(DIR_ART / "02_volume_tumor.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
### 2.2 Primeira olhada

**O que faz:** mostra o corte axial que passa pelo centro do tumor, o mapa de rótulos e o
histograma de intensidades.

**Por que:** antes de filtrar, vale confirmar a orientação (anterior no topo) e olhar a cauda
direita do histograma: no BraTS ela é o edema hiperintenso e alguns voxels de borda; no fantoma,
os voxels "quentes" de artefato. É ela que motiva a normalização robusta da seção 4.

**Resultado esperado:** três painéis; no histograma, uma cauda longa e rala à direita. No BraTS os
rótulos só distinguem cérebro e lesão — não há substância branca/cinzenta separadas.
""")
code(r"""
# Centro de massa da lesão (ou do volume, se não houver lesão)
lesao = np.isin(rotulos, [4, 5, 6])
CENTRO = tuple(int(c) for c in (ndi.center_of_mass(lesao) if lesao.any() else np.array(vol.shape) // 2))
print("Centro da lesão (z, y, x):", CENTRO)

fig, ax = plt.subplots(1, 3, figsize=(13, 4))
ax[0].imshow(vol[CENTRO[0]], cmap="gray", vmax=np.percentile(vol, 99.5)); ax[0].set_title("FLAIR — axial")
ax[1].imshow(rotulos[CENTRO[0]], cmap="tab10", vmin=0, vmax=9, interpolation="nearest"); ax[1].set_title("Rótulos")
ax[2].hist(vol[vol > 0.02].ravel(), bins=200, color="#338ced", log=True); ax[2].set_title("Histograma (escala log)")
ax[2].set_xlabel("intensidade bruta")
for a in ax[:2]:
    a.axis("off")
fig.tight_layout(); fig.savefig(DIR_ART / "01_primeira_olhada.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 3. Ingestão DICOM: escrever e ler uma série

**O que faz:** grava o volume como uma série DICOM (um arquivo `.dcm` por corte axial, com
`ImagePositionPatient`, `PixelSpacing`, `RescaleSlope/Intercept`) e depois a lê de volta, ordenando
os cortes pela posição física — exatamente o que faríamos com uma série real vinda de um PACS.
Se `DIR_DICOM_LOCAL` estiver configurado, a mesma função de leitura é usada nessa pasta.

**Por que:** DICOM real chega fora de ordem, com inteiros e fator de escala. Ordenar pelo
`InstanceNumber` é um erro comum; o correto é projetar `ImagePositionPatient` na normal do corte.
A ida e volta prova que o leitor preserva geometria e intensidade.

**Resultado esperado:** erro máximo de reconstrução ≈ resolução de quantização (`slope`) e
spacing idêntico ao original.
""")
code(r"""
def salvar_serie_dicom(volume, pasta, spacing, descricao="P01"):
    # Grava (z, y, x) como série MR em uint16 com slope/intercept.
    from pydicom.dataset import FileMetaDataset, Dataset
    from pydicom.uid import ExplicitVRLittleEndian, MRImageStorage, generate_uid

    pasta = Path(pasta); pasta.mkdir(parents=True, exist_ok=True)
    lo, hi = float(volume.min()), float(volume.max())
    slope = (hi - lo) / 65535 or 1.0
    serie_uid, estudo_uid = generate_uid(), generate_uid()
    for k, corte in enumerate(volume):
        meta = FileMetaDataset()
        meta.MediaStorageSOPClassUID = MRImageStorage
        meta.MediaStorageSOPInstanceUID = generate_uid()
        meta.TransferSyntaxUID = ExplicitVRLittleEndian
        ds = Dataset(); ds.file_meta = meta
        ds.SOPClassUID, ds.SOPInstanceUID = MRImageStorage, meta.MediaStorageSOPInstanceUID
        ds.StudyInstanceUID, ds.SeriesInstanceUID = estudo_uid, serie_uid
        ds.Modality, ds.SeriesDescription, ds.PatientID = "MR", descricao, "ANON-0001"
        ds.InstanceNumber = len(volume) - k              # propositalmente invertido
        ds.ImagePositionPatient = [0.0, 0.0, float(k * spacing[0])]
        ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
        ds.PixelSpacing = [float(spacing[1]), float(spacing[2])]
        ds.SliceThickness = float(spacing[0])
        ds.Rows, ds.Columns = corte.shape
        ds.SamplesPerPixel, ds.PhotometricInterpretation = 1, "MONOCHROME2"
        ds.BitsAllocated, ds.BitsStored, ds.HighBit, ds.PixelRepresentation = 16, 16, 15, 0
        ds.RescaleSlope, ds.RescaleIntercept = f"{slope:.10g}", f"{lo:.10g}"
        ds.PixelData = np.round((corte - lo) / slope).astype(np.uint16).tobytes()
        ds.save_as(pasta / f"corte_{k:04d}.dcm", enforce_file_format=True)
    return slope


def ler_serie_dicom(pasta):
    # Lê uma série DICOM e ordena pela posição física ao longo da normal do corte.
    arquivos = [pydicom.dcmread(p) for p in sorted(Path(pasta).glob("*.dcm"))]
    normal = np.cross(*np.reshape(np.array(arquivos[0].ImageOrientationPatient, float), (2, 3)))
    arquivos.sort(key=lambda d: float(np.dot(normal, np.array(d.ImagePositionPatient, float))))
    volume = np.stack([d.pixel_array * float(d.RescaleSlope) + float(d.RescaleIntercept) for d in arquivos])
    posicoes = [float(np.dot(normal, np.array(d.ImagePositionPatient, float))) for d in arquivos]
    dz = float(np.median(np.diff(posicoes))) if len(posicoes) > 1 else float(arquivos[0].SliceThickness)
    spacing_lido = (dz, *map(float, arquivos[0].PixelSpacing))
    return volume.astype(np.float32), spacing_lido


if pydicom:
    if DIR_DICOM_LOCAL:
        vol_dcm, sp_dcm = ler_serie_dicom(DIR_DICOM_LOCAL)
        print(f"Série local lida: {vol_dcm.shape}, spacing {sp_dcm}")
    t0 = time.perf_counter()
    slope = salvar_serie_dicom(vol, DIR_PROC / "dicom", spacing, descricao=FONTE.split(" (")[0][:64])
    vol_volta, sp_volta = ler_serie_dicom(DIR_PROC / "dicom")
    erro = np.abs(vol_volta - vol).max()
    print(f"Ida e volta DICOM: {len(vol)} cortes em {time.perf_counter() - t0:.1f}s")
    print(f"  erro máx = {erro:.2e} (slope = {slope:.2e}) · spacing lido = {sp_volta}")
    assert erro <= slope and np.allclose(sp_volta, spacing), "falha na ida e volta DICOM"
""")

# ---------------------------------------------------------------------------
md(r"""
## 4. Máscara cerebral e normalização sem vazamento de *outliers*

**O que faz:**
1. Constrói uma máscara cerebral por limiar de Otsu + preenchimento de buracos + maior componente.
2. Normaliza a intensidade para [0, 1] usando os **percentis 0,5 e 99,5 calculados só dentro da
   máscara**, e compara com o min-max ingênuo.

**Por que "sem vazamento":**
- *Outliers* (os 40 voxels quentes) não podem definir a escala — no min-max eles comprimem todo o
  tecido numa faixa estreita.
- O fundo não entra na estatística (senão o percentil baixo seria sempre ~0).
- A **segmentação de referência nunca é usada** para normalizar: ela só serve para avaliar. Usá-la
  aqui seria vazamento de rótulo.
- Com vários pacientes, parâmetros populacionais (ex.: *histogram matching*) seriam ajustados só no
  conjunto de treino; aqui a normalização é por sujeito, então não há mistura entre sujeitos.

**Resultado esperado:** no min-max, o tecido ocupa uma faixa estreita do intervalo; na versão
robusta, ocupa quase todo o [0, 1].
""")
code(r"""
def mascara_cerebral(volume):
    # Otsu no volume suavizado + fechamento + buracos + maior componente conexa.
    suave = ndi.gaussian_filter(volume, 1.0)
    limiar = filters.threshold_otsu(suave[suave < np.percentile(suave, 99.9)]) * 0.5
    m = ndi.binary_closing(suave > limiar, iterations=2)
    m = ndi.binary_fill_holes(m)
    comp, n = ndi.label(m)
    if n > 1:
        m = comp == (np.argmax(np.bincount(comp.ravel())[1:]) + 1)
    return m


def normalizar_robusto(volume, mascara, p_baixo=0.5, p_alto=99.5):
    # Escala por percentis medidos só dentro da máscara; fora dela fica 0.
    lo, hi = np.percentile(volume[mascara], [p_baixo, p_alto])
    saida = np.clip((volume - lo) / (hi - lo), 0, 1).astype(np.float32)
    saida[~mascara] = 0
    return saida, {"p_baixo": float(lo), "p_alto": float(hi)}


# BraTS já vem sem crânio: o cérebro é exatamente o que é > 0. No fantoma, Otsu + morfologia.
MASCARA = mascara_cerebral(vol) if EH_FANTOMA else ndi.binary_fill_holes(vol > 1e-3)
REF = rotulos == 3 if (rotulos == 3).any() else MASCARA        # tecido de referência
LESAO = np.isin(rotulos, [4, 5])                                  # alvo hiperintenso no FLAIR
if True:
    dice_mask = 2 * (MASCARA & (rotulos > 0)).sum() / (MASCARA.sum() + (rotulos > 0).sum())
    print(f"Dice máscara vs. cérebro verdadeiro: {dice_mask:.3f}")

minmax = (vol - vol.min()) / (vol.max() - vol.min())
vol_norm_bruto, params_norm = normalizar_robusto(vol, MASCARA)
print("Parâmetros robustos:", {k: round(v, 4) for k, v in params_norm.items()})

fig, ax = plt.subplots(1, 2, figsize=(11, 3.4), sharey=True)
for a, dados, titulo in [(ax[0], minmax, "min-max ingênuo"), (ax[1], vol_norm_bruto, "percentis 0,5–99,5 na máscara")]:
    v = dados[MASCARA]
    a.hist(v, bins=120, range=(0, 1), color="#338ced", log=True)
    p1, p99 = np.percentile(v, [1, 99])
    a.axvspan(p1, p99, color="#e76624", alpha=0.15, label=f"98% do tecido: {p99 - p1:.2f} do intervalo")
    a.set_title(titulo); a.legend(loc="upper right"); a.set_xlabel("intensidade normalizada")
fig.tight_layout(); fig.savefig(DIR_ART / "04_normalizacao.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 5. Correção de campo de viés (N4ITK)

**O que faz:** roda `N4BiasFieldCorrectionImageFilter` do SimpleITK numa versão reduzida do volume
(fator 2, para velocidade), recupera o campo de viés em resolução cheia e divide a imagem por ele.
A ordem é deliberada: **N4 roda no sinal bruto positivo, antes da normalização**, porque o modelo
do N4 é multiplicativo (`imagem = verdadeira × viés + ruído`).

**Por que:** a não uniformidade da bobina faz o mesmo tecido ter brilhos diferentes em lados
opostos do cérebro. Qualquer limiar ou filtro de borda posterior herdaria esse gradiente.

**Métricas:** coeficiente de variação (CV) da substância branca antes/depois (menor é melhor) e,
no fantoma, correlação entre o viés estimado e o viés verdadeiro.

**Resultado esperado:** o CV do tecido de referência cai. No BraTS o ganho é modesto (≈ 0,25 → 0,21
no caso 001), porque o dataset já passou por pré-processamento; no fantoma, a correlação com o viés
verdadeiro passa de 0,8. Sem SimpleITK, usa-se uma aproximação: log-imagem suavizada na máscara.

> No BraTS, "substância branca" = todo o cérebro fora da lesão (o dataset não separa os tecidos).
> Por isso o CV de partida é alto: ele mistura substância branca, cinzenta e LCR.
""")
code(r"""
def corrigir_n4(volume, mascara, fator=2, iteracoes=(50, 50, 30)):
    # Devolve (volume_corrigido, campo_de_vies) com a mesma forma da entrada.
    positivo = np.maximum(volume, 1e-4).astype(np.float32)
    if sitk is None:
        # Alternativa: viés ≈ exp(suavização forte do log dentro da máscara)
        logv = np.where(mascara, np.log(positivo), 0)
        peso = ndi.gaussian_filter(mascara.astype(np.float32), 12) + 1e-6
        vies = np.exp(ndi.gaussian_filter(logv, 12) / peso - np.log(positivo[mascara]).mean())
        return positivo / vies, vies.astype(np.float32)
    img = sitk.GetImageFromArray(positivo)
    msk = sitk.GetImageFromArray(mascara.astype(np.uint8))
    img_r, msk_r = sitk.Shrink(img, [fator] * 3), sitk.Shrink(msk, [fator] * 3)
    n4 = sitk.N4BiasFieldCorrectionImageFilter()
    n4.SetMaximumNumberOfIterations(list(iteracoes))
    n4.Execute(img_r, msk_r)
    log_vies = sitk.GetArrayFromImage(n4.GetLogBiasFieldAsImage(img)).astype(np.float32)
    vies = np.exp(log_vies)
    return positivo / vies, vies


def cv(volume, regiao):
    v = volume[regiao]
    return float(v.std() / v.mean())


t0 = time.perf_counter()
vol_n4_bruto, vies_estimado = corrigir_n4(vol, MASCARA)
TEMPO_N4 = time.perf_counter() - t0

# Normaliza as duas versões do mesmo jeito (seção 4) para comparação justa
VOLS: dict[str, np.ndarray] = {}
VOLS["original"], _ = normalizar_robusto(vol, MASCARA)
VOLS["n4"], _ = normalizar_robusto(vol_n4_bruto, MASCARA)
TEMPOS = {"original": 0.0, "n4": TEMPO_N4}

linha = {"CV subst. branca antes": cv(vol, REF), "CV subst. branca depois": cv(vol_n4_bruto, REF),
         "tempo (s)": TEMPO_N4}
if EH_FANTOMA:
    linha["corr(viés estimado, verdadeiro)"] = float(np.corrcoef(
        np.log(vies_estimado[MASCARA]), np.log(vies_real[MASCARA]))[0, 1])
display(pd.Series(linha).round(4).to_frame("N4"))

z = CENTRO[0]
fig, ax = plt.subplots(1, 4 if EH_FANTOMA else 3, figsize=(14, 3.6))
ax[0].imshow(VOLS["original"][z], cmap="gray"); ax[0].set_title("antes")
ax[1].imshow(VOLS["n4"][z], cmap="gray"); ax[1].set_title("depois do N4")
ax[2].imshow(np.where(MASCARA[z], vies_estimado[z], np.nan), cmap="magma"); ax[2].set_title("viés estimado")
if EH_FANTOMA:
    ax[3].imshow(np.where(MASCARA[z], vies_real[z], np.nan), cmap="magma"); ax[3].set_title("viés verdadeiro")
for a in ax:
    a.axis("off")
fig.tight_layout(); fig.savefig(DIR_ART / "05_n4.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 6. Redução de ruído: Non-Local Means e Perona-Malik

**O que faz:**
- **Non-Local Means (NLM)** 3D (`skimage.restoration.denoise_nl_means`): cada voxel vira a média de
  voxels cujas *vizinhanças* são parecidas, mesmo que estejam longe. O σ do ruído é estimado no
  próprio volume (`estimate_sigma`) e `h = 0,8·σ`.
- **Difusão anisotrópica de Perona-Malik** 3D, implementada aqui em NumPy: difunde a intensidade
  só onde o gradiente é pequeno (`c(∇I) = exp(−(|∇I|/κ)²)`), preservando bordas.

**Por que os dois:** NLM explora redundância de textura (ótimo em tecido homogêneo); Perona-Malik é
local e explicitamente guiado por bordas. Eles erram de jeitos diferentes, o que é exatamente o que
o mapa de divergência (seção 10) vai mostrar.

**Detalhe numérico:** com 6 vizinhos em 3D, a difusão explícita é estável para `γ ≤ 1/6`; usamos
`γ = 0,1`. Bordas do volume com fluxo zero (sem `np.roll`, que "dá a volta").

**Resultado esperado:** aumento de SNR na substância branca com contraste da lesão preservado.
""")
code(r"""
def perona_malik_3d(volume, n_iter=12, kappa=0.06, gamma=0.1):
    # Difusão anisotrópica de Perona-Malik (função de condução exponencial).
    u = volume.astype(np.float32).copy()
    for _ in range(n_iter):
        fluxo = np.zeros_like(u)
        for eixo in range(3):
            primeiro = np.take(u, [0], axis=eixo)
            ultimo = np.take(u, [-1], axis=eixo)
            frente = np.diff(u, axis=eixo, append=ultimo)      # u[i+1] − u[i], 0 na borda
            tras = -np.diff(u, axis=eixo, prepend=primeiro)    # u[i−1] − u[i], 0 na borda
            for d in (frente, tras):
                fluxo += np.exp(-(d / kappa) ** 2) * d
        u += gamma * fluxo
    return u


base_n4 = VOLS["n4"]
sigma_est = float(np.mean(restoration.estimate_sigma(base_n4, channel_axis=None)))
print(f"σ estimado do ruído (escala normalizada): {sigma_est:.4f}")

t0 = time.perf_counter()
VOLS["nlm"] = restoration.denoise_nl_means(base_n4, h=0.8 * sigma_est, sigma=sigma_est,
                                           patch_size=3, patch_distance=4, fast_mode=True,
                                           channel_axis=None).astype(np.float32) * MASCARA
TEMPOS["nlm"] = time.perf_counter() - t0

t0 = time.perf_counter()
VOLS["perona_malik"] = perona_malik_3d(base_n4) * MASCARA
TEMPOS["perona_malik"] = time.perf_counter() - t0
print({k: f"{v:.1f}s" for k, v in TEMPOS.items()})

y0, x0 = CENTRO[1], CENTRO[2]
recorte = (CENTRO[0], slice(max(y0 - 40, 0), y0 + 40), slice(max(x0 - 40, 0), x0 + 40))
fig, ax = plt.subplots(1, 3, figsize=(12, 4))
for a, nome in zip(ax, ["n4", "nlm", "perona_malik"]):
    a.imshow(VOLS[nome][recorte], cmap="gray", vmin=0, vmax=1); a.set_title(nome); a.axis("off")
fig.tight_layout(); fig.savefig(DIR_ART / "06_ruido.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 7. Realce de contraste: CLAHE 3D

**O que faz:** equalização adaptativa de histograma com limite de contraste
(`skimage.exposure.equalize_adapthist`) aplicada **em 3D** (blocos de 12×16×16 voxels) sobre o
volume já sem ruído (NLM).

**Por que 3D e depois do NLM:** CLAHE amplifica contraste local — inclusive o do ruído. Aplicá-lo
antes da redução de ruído é um erro clássico. E por corte 2D criaria descontinuidades entre cortes
vizinhos, visíveis nas reconstruções coronal e sagital.

**Resultado esperado:** lesão e córtex mais destacados; ruído do fundo sob controle pelo `clip_limit`.
""")
code(r"""
t0 = time.perf_counter()
VOLS["clahe"] = exposure.equalize_adapthist(VOLS["nlm"], kernel_size=(12, 16, 16),
                                            clip_limit=0.012).astype(np.float32) * MASCARA
TEMPOS["clahe"] = time.perf_counter() - t0

fig, ax = plt.subplots(1, 2, figsize=(9, 4))
ax[0].imshow(VOLS["nlm"][:, CENTRO[1]], cmap="gray", origin="lower"); ax[0].set_title("NLM — coronal")
ax[1].imshow(VOLS["clahe"][:, CENTRO[1]], cmap="gray", origin="lower"); ax[1].set_title("NLM + CLAHE 3D — coronal")
for a in ax:
    a.axis("off")
fig.tight_layout(); fig.savefig(DIR_ART / "07_clahe.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 8. Bordas e textura: Sobel, Scharr, LoG, Canny e LBP

**O que faz:** sobre a mesma base (N4 + NLM), calcula:

| Filtro | Dimensão | O que mede |
|---|---|---|
| **Sobel** | 3D | magnitude do gradiente (diferenças com suavização separável) |
| **Scharr** | 3D | gradiente com melhor isotropia rotacional |
| **LoG** (σ = 1,2 voxel) | 3D | segunda derivada: cruzamentos e manchas |
| **Canny** | 2D por corte axial | bordas finas com histerese (binário) |
| **LBP uniforme** (P = 8, R = 1) | 2D por corte axial | microtextura local (código 0–9) |

**Por que Canny e LBP por corte:** as implementações de referência do scikit-image são 2D. Para não
fingir uma isotropia que não existe, isso fica registrado na seção de limitações. O Canny binário é
suavizado (σ = 0,8) para virar uma "densidade de borda" comparável aos outros mapas.

**Resultado esperado:** mapas de borda com resposta forte nos limites tecido/lesão e LBP destacando
textura no córtex e no tumor.
""")
code(r"""
base = VOLS["nlm"]


def por_corte(funcao, volume):
    # Aplica uma função 2D em cada corte axial.
    return np.stack([funcao(volume[k], k) for k in range(volume.shape[0])]).astype(np.float32)


def canny_corte(fatia, k):
    if not MASCARA[k].any():
        return np.zeros_like(fatia)
    return feature.canny(fatia, sigma=1.4, low_threshold=0.04, high_threshold=0.10, mask=MASCARA[k])


def lbp_corte(fatia, k):
    codigo = feature.local_binary_pattern((fatia * 255).astype(np.uint8), P=8, R=1, method="uniform")
    return codigo / 9.0


bordas = {
    "sobel": lambda: filters.sobel(base),
    "scharr": lambda: filters.scharr(base),
    "log": lambda: np.abs(ndi.gaussian_laplace(base, sigma=1.2)),
    "canny": lambda: ndi.gaussian_filter(por_corte(canny_corte, base), 0.8),
    "lbp": lambda: por_corte(lbp_corte, base),
}
for nome, f in bordas.items():
    t0 = time.perf_counter()
    VOLS[nome] = (f() * MASCARA).astype(np.float32)
    TEMPOS[nome] = time.perf_counter() - t0

fig, ax = plt.subplots(1, 5, figsize=(17, 3.6))
for a, nome in zip(ax, bordas):
    v = VOLS[nome][CENTRO[0]]
    a.imshow(v, cmap="gray", vmax=np.percentile(v[MASCARA[CENTRO[0]]], 99.5)); a.set_title(nome); a.axis("off")
fig.tight_layout(); fig.savefig(DIR_ART / "08_bordas_textura.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 9. Métricas do domínio

**O que faz:** avalia cada mapa contra a verdade de referência com métricas que um físico médico
ou radiologista reconheceria:

- **SNR da substância branca** = média / desvio no tecido de referência (filtros de intensidade).
- **CNR lesão × substância branca** = |μ_lesão − μ_SB| / σ_SB.
- **Dice de uma segmentação ingênua**: limiar multi-Otsu (classe mais brilhante) + maior componente,
  comparado à lesão (edema + realçante). Não é um segmentador — é um *teste de estresse* que mostra
  quanto o pré-processamento muda uma decisão automática a jusante.
- **AUROC de borda** (filtros de borda/textura): o quanto o mapa separa voxels que estão numa
  fronteira entre tecidos (gradiente morfológico dos rótulos) dos demais. AUROC é calculada pela
  estatística de Mann–Whitney, sem dependências extras.
- **Tempo** de execução.

**Por que:** "ficou mais bonito" não é métrica. Cada número aqui responde a uma pergunta clínica:
o ruído caiu? a lesão destaca mais? uma etapa automática acerta mais? o filtro acha a fronteira certa?

**Resultado esperado — BraTS20_Training_001:**
- Pré-processamento leve (N4, NLM, Perona-Malik) quase não muda o Dice (≈ 0,84–0,86): o FLAIR do
  BraTS já é limpo, e o σ estimado do ruído é ~6× menor que no fantoma.
- O **CLAHE é o grande vilão**: CNR cai de ≈ 3,8 para ≈ 1,4 e o Dice de ≈ 0,86 para ≈ 0,51. Ao
  equalizar localmente, ele nivela a lesão com o tecido ao redor — bom para o olho, ruim para limiar.
- **Sobel e Scharr** separam bem as fronteiras (AUROC ≈ 0,88). **Canny fica perto do acaso** (≈ 0,45):
  os limiares de histerese fixos foram calibrados no fantoma e são rígidos demais para o contraste
  real — exatamente o tipo de fragilidade que o mapa de divergência quer expor.

**Contraste com o fantoma (`P01_USAR_KAGGLE=0`):** lá o campo de viés é forte, então o N4 leva o Dice
de 0,36 a 0,98 e Canny chega a 0,95 de AUROC. Um pipeline ajustado em dado sintético não transfere
sozinho para o real.
""")
code(r"""
INTENSIDADE = ["original", "n4", "nlm", "perona_malik", "clahe"]
BORDA = ["sobel", "scharr", "log", "canny", "lbp"]
FRONTEIRA = (ndi.morphological_gradient(rotulos, size=3) > 0) & MASCARA


def auroc(pontos, positivos):
    # AUROC via Mann–Whitney: P(score de positivo > score de negativo).
    r = stats.rankdata(pontos)
    n_pos, n_neg = positivos.sum(), (~positivos).sum()
    return float((r[positivos].sum() - n_pos * (n_pos + 1) / 2) / (n_pos * n_neg))


def dice_ingenuo(volume):
    v = volume[MASCARA]
    limiar = filters.threshold_multiotsu(v, classes=3)[-1]
    seg = (volume > limiar) & MASCARA
    comp, n = ndi.label(seg)
    if n:
        seg = comp == (np.argmax(np.bincount(comp.ravel())[1:]) + 1)
    return float(2 * (seg & LESAO).sum() / (seg.sum() + LESAO.sum()))


# Amostra fixa de voxels para a AUROC (rápido e reprodutível)
idx_amostra = rng.choice(np.flatnonzero(MASCARA), size=min(250_000, int(MASCARA.sum())), replace=False)

linhas = []
for nome in INTENSIDADE + BORDA:
    v = VOLS[nome]
    linha = {"id": nome, "grupo": "intensidade" if nome in INTENSIDADE else "borda/textura",
             "tempo_s": TEMPOS[nome]}
    if nome in INTENSIDADE:
        sb = v[REF]
        linha["snr_sb"] = float(sb.mean() / sb.std())
        linha["cnr_lesao"] = float(abs(v[LESAO].mean() - sb.mean()) / sb.std()) if LESAO.any() else np.nan
        linha["dice_ingenuo"] = dice_ingenuo(v) if LESAO.any() else np.nan
    linha["auroc_borda"] = auroc(v.ravel()[idx_amostra], FRONTEIRA.ravel()[idx_amostra])
    linhas.append(linha)

METRICAS = pd.DataFrame(linhas).set_index("id")
METRICAS.style.format("{:.3f}", subset=METRICAS.columns.drop("grupo")).background_gradient(
    subset=["snr_sb", "cnr_lesao", "dice_ingenuo", "auroc_borda"], cmap="Blues")
""")

# ---------------------------------------------------------------------------
md(r"""
## 10. Mapa de divergência entre filtros (o ângulo original deste projeto)

**O que faz:**
1. Converte cada mapa em **posto percentil** dentro do cérebro (0 = menor resposta, 1 = maior).
   Isso coloca filtros de escalas muito diferentes (gradiente, laplaciano, densidade de Canny) na mesma régua.
2. Para cada voxel, calcula dois números sobre a família de borda (Sobel, Scharr, LoG, Canny):
   - **consenso** = média dos postos (quanto os filtros, juntos, "acham" que há borda);
   - **divergência** = desvio-padrão dos postos (quanto eles discordam).
   O LBP fica fora: ele mede textura, não borda, e misturá-lo inflaria a divergência em todo lugar.
   O mesmo é feito para a família de intensidade (original, N4, NLM, Perona-Malik, CLAHE).
3. Compara três regiões: **fronteira da lesão**, **fronteiras entre tecidos sadios** e **interior homogêneo**.
4. Cruza consenso × divergência e marca **bordas contestadas**: voxels com consenso alto (> 0,6) e
   divergência no quartil superior — onde *algum* filtro vê borda forte e outro não.
5. Calcula a matriz de **correlação de Spearman** entre todos os mapas.

**Por que:** um radiologista que alterna filtros procura consenso. Onde todos concordam, a estrutura é
robusta; onde discordam, a leitura depende da escolha de filtro — e é aí que um modelo treinado com um
pré-processamento pode falhar com outro. O mapa vira uma **camada de incerteza visualizável** no 3D.

**Resultado esperado (e o que de fato aparece no BraTS20_Training_001):**
- A divergência *sozinha* é parecida na lesão e no interior (≈ 0,17): no tecido liso ela mede ruído.
- O **cruzamento com o consenso** é que informa: ≈ 41 % dos voxels das **fronteiras sadias** (sulcos,
  ventrículos, superfície do córtex) são *bordas contestadas*, contra ≈ 14 % na **fronteira da lesão**
  e ≈ 2 % no interior. Ou seja: no caso real, a borda do tumor é *mais consensual* que a anatomia fina
  — os filtros concordam onde o contraste é grande e brigam nas estruturas pequenas.
- Sobel e Scharr saem quase redundantes no Spearman (ρ ≈ 0,99); LBP se descola do resto.

No fantoma o padrão é diferente (≈ 19 % na lesão vs. 17 % nas fronteiras sadias), porque a anatomia
sintética não tem sulcos finos.
""")
code(r"""
def posto_percentil(volume, mascara):
    # Posto em [0, 1] dentro da máscara; 0 fora.
    saida = np.zeros(volume.shape, np.float32)
    v = volume[mascara]
    saida[mascara] = (stats.rankdata(v, method="average") - 1) / max(v.size - 1, 1)
    return saida


FAMILIA_BORDA = ["sobel", "scharr", "log", "canny"]
postos = {nome: posto_percentil(VOLS[nome], MASCARA) for nome in INTENSIDADE + BORDA}
pilha_borda = np.stack([postos[n] for n in FAMILIA_BORDA])
CONSENSO = pilha_borda.mean(0) * MASCARA
VOLS["div_bordas"] = pilha_borda.std(0) * MASCARA
VOLS["div_intensidade"] = np.std(np.stack([postos[n] for n in INTENSIDADE]), axis=0) * MASCARA

# Bordas contestadas: consenso alto e divergência no quartil superior
q75 = np.percentile(VOLS["div_bordas"][MASCARA], 75)
CONTESTADA = (CONSENSO > 0.6) & (VOLS["div_bordas"] > q75) & MASCARA

fronteira_lesao = (ndi.binary_dilation(LESAO, iterations=1) & ~ndi.binary_erosion(LESAO, iterations=1)) if LESAO.any() else np.zeros_like(MASCARA)
fronteira_sadia = FRONTEIRA & ~ndi.binary_dilation(LESAO, iterations=3)
interior = MASCARA & ~ndi.binary_dilation(FRONTEIRA, iterations=2)
regioes = {"fronteira da lesão": fronteira_lesao, "fronteiras sadias": fronteira_sadia, "interior homogêneo": interior}

DIVERGENCIA = pd.DataFrame({
    "consenso de borda": {r: float(CONSENSO[m].mean()) for r, m in regioes.items()},
    "div_bordas": {r: float(VOLS["div_bordas"][m].mean()) for r, m in regioes.items()},
    "div_intensidade": {r: float(VOLS["div_intensidade"][m].mean()) for r, m in regioes.items()},
    "% bordas contestadas": {r: float(100 * CONTESTADA[m].mean()) for r, m in regioes.items()},
})
display(DIVERGENCIA.round(3))
for regiao in regioes:
    print(f"{regiao:>20}: divergência {DIVERGENCIA.loc[regiao, 'div_bordas']:.3f} · "
          f"bordas contestadas {DIVERGENCIA.loc[regiao, '% bordas contestadas']:.1f}%")

amostra = {n: postos[n].ravel()[idx_amostra] for n in postos}
SPEARMAN = pd.DataFrame(amostra).corr(method="pearson")  # Pearson sobre postos = Spearman

z = CENTRO[0]
fig, ax = plt.subplots(1, 4, figsize=(19, 4.6), gridspec_kw={"width_ratios": [1, 1, 1, 1.25]})
paineis = [(CONSENSO, "consenso de borda", "viridis"), (VOLS["div_bordas"], "divergência · bordas", "magma"),
           (np.where(CONTESTADA, 1.0, 0.0), "bordas contestadas", "magma")]
for a, (dados, titulo, cm) in zip(ax[:3], paineis):
    im = a.imshow(np.where(MASCARA[z], dados[z], np.nan), cmap=cm)
    if LESAO.any():
        a.contour(LESAO[z], levels=[0.5], colors="#33d6ff", linewidths=0.8)
    a.set_title(titulo); a.axis("off"); fig.colorbar(im, ax=a, shrink=0.8)
im = ax[3].imshow(SPEARMAN, cmap="RdBu_r", vmin=-1, vmax=1)
ax[3].set_xticks(range(len(SPEARMAN)), SPEARMAN.columns, rotation=60, ha="right")
ax[3].set_yticks(range(len(SPEARMAN)), SPEARMAN.index); ax[3].grid(False)
ax[3].set_title("Spearman entre filtros"); fig.colorbar(im, ax=ax[3], shrink=0.8)
fig.tight_layout(); fig.savefig(DIR_ART / "10_divergencia.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 11. Pseudo-cores clínicas e viés perceptual

**O que faz:** para cada mapa de cor candidato (`gray`, `bone`, `viridis`, `magma`, `inferno`, `hot`,
`jet`), converte a rampa para CIELAB e plota a **luminância perceptual L\*** ao longo da escala.
Também conta quantas vezes L\* inverte de direção.

**Por que — aviso técnico:** o olho lê *intensidade* pela luminância. Num mapa como **`jet`**, L\* sobe
e desce: valores diferentes ficam com o mesmo brilho, surgem "bordas" falsas nas transições
ciano→amarelo e o meio da escala parece mais intenso que o topo. Em imagem médica isso pode criar
lesões aparentes ou esconder gradientes reais. Mapas perceptualmente uniformes (`viridis`, `magma`,
`inferno`) e o próprio `gray` têm L\* monotônico. O `jet` fica disponível no site **com um alerta
visível**, porque ainda aparece em softwares clínicos e a comparação é didática.

**Resultado esperado:** curvas monotônicas para todos, exceto `jet`, com 3 inversões de L*.
As tabelas de cor (256 × RGB) seguem para o site, que usa exatamente as mesmas cores.
""")
code(r"""
import matplotlib as mpl

NOMES_CMAP = ["gray", "bone", "viridis", "magma", "inferno", "hot", "jet"]
CMAPS, LSTAR, AUDITORIA = {}, {}, []
for nome in NOMES_CMAP:
    rgb = mpl.colormaps[nome](np.linspace(0, 1, 256))[:, :3]
    lstar = color.rgb2lab(rgb[None, :, :])[0, :, 0]
    passos = np.sign(np.diff(lstar))
    passos = passos[passos != 0]
    inversoes = int(np.sum(passos[1:] != passos[:-1]))
    CMAPS[nome] = (rgb * 255).round().astype(int).tolist()
    LSTAR[nome] = lstar[::8].round(2).tolist()          # 32 pontos bastam para o gráfico
    AUDITORIA.append({"mapa": nome, "inversões de L*": inversoes,
                      "faixa de L*": float(lstar.max() - lstar.min()),
                      "perceptualmente monotônico": inversoes == 0})
AUDITORIA = pd.DataFrame(AUDITORIA).set_index("mapa")
display(AUDITORIA.round(1))

fig, ax = plt.subplots(1, 2, figsize=(13, 3.8), gridspec_kw={"width_ratios": [1.2, 1]})
x = np.linspace(0, 1, 32)
for nome in ["gray", "viridis", "jet"]:          # três séries para leitura limpa
    ax[0].plot(x, LSTAR[nome], lw=2, label=nome)
ax[0].set_xlabel("posição na escala"); ax[0].set_ylabel("L* (CIELAB)"); ax[0].legend()
ax[0].set_title("Luminância perceptual ao longo do mapa de cor")
fatia = VOLS["clahe"][CENTRO[0]]
ax[1].imshow(np.hstack([fatia, np.ones((fatia.shape[0], 4)), fatia]), cmap="jet")
ax[1].set_title("mesmo corte em jet: bordas falsas nas transições de matiz"); ax[1].axis("off")
fig.tight_layout(); fig.savefig(DIR_ART / "11_pseudocores.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 12. Cortes ortogonais e oblíquos

**O que faz:**
- Mostra **axial, coronal e sagital** passando pelo centro da lesão para quatro mapas.
- Implementa `corte_obliquo(volume, centro, normal)`: monta uma base ortonormal `(u, v)` perpendicular
  à normal, amostra o volume nesse plano com interpolação trilinear (`map_coordinates`) e respeita o
  spacing físico (a normal é dada em mm, não em voxels).

**Por que:** lesões raramente se alinham aos eixos do scanner. O plano oblíquo é o mesmo conceito do
*clipping plane* do site — lá implementado em GLSL, aqui em NumPy para conferência.

**Resultado esperado:** uma grade 4 × 4 (três cortes ortogonais + um oblíquo por mapa).
""")
code(r"""
def corte_obliquo(volume, centro, normal_mm, tamanho=128, passo_mm=1.5, spacing=spacing):
    # Amostra um plano arbitrário. normal_mm em (z, y, x), em milímetros.
    n = np.asarray(normal_mm, float); n /= np.linalg.norm(n)
    auxiliar = np.array([1.0, 0, 0]) if abs(n[0]) < 0.9 else np.array([0, 1.0, 0])
    u = np.cross(n, auxiliar); u /= np.linalg.norm(u)
    v = np.cross(n, u)
    t = (np.arange(tamanho) - tamanho / 2) * passo_mm
    a, b = np.meshgrid(t, t, indexing="ij")
    pontos_mm = np.asarray(centro, float)[:, None, None] * np.asarray(spacing)[:, None, None] \
        + u[:, None, None] * a + v[:, None, None] * b
    coords = pontos_mm / np.asarray(spacing)[:, None, None]
    return ndi.map_coordinates(volume, coords, order=1, mode="constant", cval=0.0)


NORMAL_OBLIQUA = (0.45, 0.35, 0.82)
mostrar = ["clahe", "nlm", "sobel", "div_bordas"]
fig, ax = plt.subplots(len(mostrar), 4, figsize=(13, 3.2 * len(mostrar)))
for i, nome in enumerate(mostrar):
    v = VOLS[nome]
    cm = "magma" if nome.startswith("div") else "gray"
    vmax = np.percentile(v[MASCARA], 99.5)
    cortes = [v[CENTRO[0]], v[:, CENTRO[1]], v[:, :, CENTRO[2]], corte_obliquo(v, CENTRO, NORMAL_OBLIQUA)]
    titulos = ["axial", "coronal", "sagital", "oblíquo"]
    for j, (c, t) in enumerate(zip(cortes, titulos)):
        aspecto = spacing[0] / spacing[1] if j in (1, 2) else 1
        ax[i, j].imshow(c, cmap=cm, vmin=0, vmax=vmax, origin="lower" if j in (1, 2) else "upper", aspect=aspecto)
        ax[i, j].set_title(f"{nome} · {t}", fontsize=9); ax[i, j].axis("off")
fig.tight_layout(); fig.savefig(DIR_ART / "12_cortes.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 13. Exportação para o site

**O que faz:** grava em `web/public/data/p01/`:
- um arquivo `<id>.u8.bin` por mapa — `uint8`, ordem C `(z, y, x)`, ou seja, **x varia mais rápido**,
  exatamente o layout que `THREE.Data3DTexture(width = x, height = y, depth = z)` espera;
- `labels.u8.bin` com os rótulos (para o *overlay* do tumor no visualizador);
- `manifest.json` com forma, spacing, descrição de cada mapa, histogramas (64 *bins*), métricas,
  divergência por região, matriz de Spearman, tabelas de cor e curvas L\*.

**Por que `uint8` com escala robusta:** 96 × 128 × 128 = 1,5 MB por mapa; o navegador amostra em
8 bits de qualquer forma, e a escala por percentis (0,5–99,5 dentro do cérebro) usa bem os 256 níveis.

**Resultado esperado:** ~13 arquivos binários + manifesto; o site passa a mostrar os dados reais
deste notebook em vez do fallback gerado no navegador.
""")
code(r"""
DESCRICOES = {
    "original": ("Original normalizado", "intensidade", "Percentis 0,5–99,5 dentro do cérebro."),
    "n4": ("N4ITK", "intensidade", "Campo de viés removido (SimpleITK)."),
    "nlm": ("Non-Local Means", "intensidade", "Média de vizinhanças semelhantes, h = 0,8σ."),
    "perona_malik": ("Perona-Malik", "intensidade", "Difusão anisotrópica que preserva bordas."),
    "clahe": ("CLAHE 3D", "intensidade", "Equalização adaptativa sobre o NLM."),
    "sobel": ("Sobel", "borda", "Magnitude do gradiente 3D."),
    "scharr": ("Scharr", "borda", "Gradiente 3D com melhor isotropia."),
    "log": ("LoG σ=1,2", "borda", "|Laplaciano do Gaussiano|."),
    "canny": ("Canny", "borda", "Bordas por corte axial, suavizadas."),
    "lbp": ("LBP uniforme", "textura", "Padrão binário local P=8, R=1."),
    "div_bordas": ("Divergência · bordas", "divergencia", "Desvio dos postos entre Sobel, Scharr, LoG e Canny."),
    "consenso": ("Consenso de borda", "divergencia", "Média dos postos dos filtros de borda."),
    "div_intensidade": ("Divergência · intensidade", "divergencia", "Desvio dos postos entre filtros de intensidade."),
}


def para_u8(volume):
    lo, hi = np.percentile(volume[MASCARA], [0.5, 99.5])
    return (np.clip((volume - lo) / (hi - lo + 1e-12), 0, 1) * 255 * MASCARA).round().astype(np.uint8)


volumes_manifesto = []
VOLS["consenso"] = CONSENSO
for nome, (titulo, grupo, descricao) in DESCRICOES.items():
    dados = para_u8(VOLS[nome])
    dados.tofile(DIR_WEB / f"{nome}.u8.bin")
    hist, _ = np.histogram(dados[MASCARA], bins=64, range=(0, 256))
    volumes_manifesto.append({"id": nome, "nome": titulo, "grupo": grupo, "descricao": descricao,
                              "arquivo": f"{nome}.u8.bin", "histograma": hist.tolist()})
rotulos.astype(np.uint8).tofile(DIR_WEB / "labels.u8.bin")


def limpar(x):
    # NaN não existe em JSON: vira null.
    return None if isinstance(x, float) and not np.isfinite(x) else x


manifesto = {
    "id": "p01",
    "titulo": "RM NIfTI & DICOM — filtros clínicos e cortes 3D",
    "fonte": FONTE, "sintetico": EH_FANTOMA, "seed": SEED,
    "gerado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    "forma": list(map(int, vol.shape)), "ordem": "zyx (x varia mais rápido)",
    "spacing_mm": list(map(float, spacing)), "centro_lesao": list(CENTRO),
    "rotulos": {str(k): v for k, v in ROTULOS.items()},
    "volumes": volumes_manifesto,
    "metricas": [{k: limpar(v) for k, v in {"id": i, **linha}.items()}
                 for i, linha in METRICAS.round(4).to_dict(orient="index").items()],
    "divergencia_regioes": DIVERGENCIA.round(4).reset_index(names="regiao").to_dict(orient="records"),
    "spearman": {"ids": list(SPEARMAN.columns), "matriz": SPEARMAN.round(3).values.tolist()},
    "colormaps": CMAPS, "lstar": LSTAR,
    "auditoria_cores": AUDITORIA.reset_index().to_dict(orient="records"),
}
(DIR_WEB / "manifest.json").write_text(json.dumps(manifesto, ensure_ascii=False, default=float))
METRICAS.to_csv(DIR_ART / "metricas.csv")

total_mb = sum(p.stat().st_size for p in DIR_WEB.glob("*")) / 1e6
print(f"Exportado para {DIR_WEB.relative_to(RAIZ)}: {len(list(DIR_WEB.glob('*')))} arquivos, {total_mb:.1f} MB")
""")

# ---------------------------------------------------------------------------
md(r"""
### 13.1 Malhas 3D do tumor (marching cubes)

**O que faz:** transforma cada sub-região da segmentação (edema, tumor realçante, necrose) e a
superfície do cérebro em **malhas triangulares** com `skimage.measure.marching_cubes`:
1. suaviza a máscara binária (gaussiano σ = 0,8) para a malha não sair "em degraus";
2. extrai a isossuperfície no nível 0,5, já em milímetros (`spacing`);
3. converte os vértices para o espaço local do visualizador (`[-0,5; 0,5]` em x, y, z);
4. grava tudo num único `meshes.bin` (posições `float32` + índices `uint32`) e descreve cada malha
   no `manifest.json`, com **volume em mL** e área de superfície em cm².

**Por que:** o volume renderizado (raymarching) mostra intensidade; a malha mostra **forma**. É o
"modelo 3D" que o Estúdio usa para recortar, girar e medir o tumor — e o volume em mL é a medida que
um laudo de neuro-oncologia de fato reporta (critérios RANO usam volumetria cada vez mais).

**Resultado esperado:** quatro malhas; o edema é a maior, a necrose a menor. Volumes calculados na grade
reamostrada (96 × 128 × 128) diferem um pouco dos da resolução original (seção 2.1).
""")
code(r"""
from skimage import measure

MALHAS_DEF = [
    ("cerebro", "Cérebro", "#cfccc2", MASCARA, 2),
    ("edema", "Edema", "#f5b544", rotulos == 4, 1),
    ("realcante", "Tumor realçante", "#ff6259", rotulos == 5, 1),
    ("necrose", "Necrose", "#9887ef", rotulos == 6, 1),
]
forma_zyx = np.array(vol.shape, float)
voxel_ml = float(np.prod(spacing)) / 1000.0

blocos, itens = [], []
deslocamento = 0
for mid, nome, cor, mascara_regiao, passo in MALHAS_DEF:
    if mascara_regiao.sum() < 30:
        print(f"{nome}: vazio, pulado"); continue
    campo = ndi.gaussian_filter(mascara_regiao.astype(np.float32), 0.8)
    verts, faces, _, _ = measure.marching_cubes(campo, level=0.5, step_size=passo, allow_degenerate=False)
    area_cm2 = measure.mesh_surface_area(verts * np.asarray(spacing), faces) / 100.0
    # (z, y, x) em voxels → (x, y, z) no espaço local [-0,5; 0,5], centro do voxel em (i + 0,5)/n
    local = ((verts + 0.5) / forma_zyx - 0.5)[:, ::-1].astype(np.float32)
    faces = faces[:, ::-1].astype(np.uint32)     # trocar a ordem dos eixos inverte a orientação
    blocos += [local.tobytes(), faces.tobytes()]
    itens.append({"id": mid, "nome": nome, "cor": cor,
                  "volume_ml": round(float(mascara_regiao.sum() * voxel_ml), 2),
                  "area_cm2": round(float(area_cm2), 1),
                  "pos_offset": deslocamento, "n_vertices": int(len(local)),
                  "idx_offset": deslocamento + local.nbytes, "n_indices": int(faces.size)})
    deslocamento += local.nbytes + faces.nbytes

(DIR_WEB / "meshes.bin").write_bytes(b"".join(blocos))
manifesto["malhas"] = {"arquivo": "meshes.bin", "itens": itens}
(DIR_WEB / "manifest.json").write_text(json.dumps(manifesto, ensure_ascii=False, default=float))

MALHAS = pd.DataFrame(itens).set_index("id")[["nome", "volume_ml", "area_cm2", "n_vertices"]]
display(MALHAS)
print(f"meshes.bin: {deslocamento / 1e6:.1f} MB")

# Pré-visualização estática (o interativo está no Estúdio 3D, seção 15)
fig = plt.figure(figsize=(7, 6))
ax3 = fig.add_subplot(projection="3d")
for mid, nome, cor, mascara_regiao, _ in MALHAS_DEF[1:]:
    if mascara_regiao.sum() < 30:
        continue
    v, f, _, _ = measure.marching_cubes(ndi.gaussian_filter(mascara_regiao.astype(np.float32), 0.8), 0.5, step_size=2)
    v = v * np.asarray(spacing)
    ax3.plot_trisurf(v[:, 2], v[:, 1], f, v[:, 0], color=cor, alpha=0.55 if mid == "edema" else 0.9, linewidth=0)
ax3.set_xlabel("x (mm)"); ax3.set_ylabel("y (mm)"); ax3.set_zlabel("z (mm)")
ax3.set_title("Sub-regiões do tumor (marching cubes)")
fig.tight_layout(); fig.savefig(DIR_ART / "13_malhas_tumor.png"); plt.show()
""")

# ---------------------------------------------------------------------------
md(r"""
## 14. Vieses, limitações e próximos passos

**Dados**
- Um único caso BraTS (`CASO_BRATS`) não representa a coorte: o caso 001 tem ≈ 212 mL de tumor,
  mais que o dobro da mediana da amostra (≈ 83 mL) — é um dos maiores. Troque `P01_CASO` para testar outros.
- O caso `BraTS20_Training_355` tem a segmentação com nome fora do padrão (`W39_1998.09.19_Segm.nii`)
  e fica fora da contagem de 368 casos com `*_seg.nii`.
- A reamostragem para 96 × 128 × 128 deixa o spacing anisotrópico (≈ 1,4 × 1,35 × 1,07 mm).
- O fantoma (fallback) é uma caricatura útil: anatomia elipsoidal, tumor único e ruído estacionário. Métricas
  aqui **não** transferem para pacientes reais; servem para comparar filtros entre si.
- BraTS é *skull-stripped*, co-registrado e reamostrado a 1 mm³ — um cenário muito mais limpo que a
  rotina clínica. Pacientes vêm de poucos centros, com viés de equipamento, protocolo e população.
- Neste notebook não há conjunto de teste: a normalização é por sujeito e nenhum hiperparâmetro foi
  ajustado olhando a métrica final. Ajustar `kappa`, `h` ou `clip_limit` para maximizar o Dice aqui
  seria vazamento.

**Métodos**
- Canny e LBP são 2D por corte; a resposta muda com a orientação de aquisição. Os limiares do Canny
  são fixos (0,04/0,10); no BraTS um limiar relativo (quantis do gradiente) seria mais justo.
- A AUROC de borda conta qualquer fronteira entre tecidos, não só a da lesão.
- O Dice "ingênuo" mede sensibilidade ao pré-processamento, não a qualidade de um segmentador.
- A divergência usa desvio-padrão de postos com peso igual entre filtros; no interior homogêneo ela
  mede sobretudo ruído, por isso o sinal útil é o cruzamento com o consenso (bordas contestadas).
  Além disso, filtros quase redundantes
  (Sobel e Scharr, ver Spearman) contam duas vezes. Uma versão ponderada pela correlação é um bom passo.

**Visualização**
- `jet` tem L\* não monotônico; no site aparece com alerta.
- A exportação em 8 bits perde a faixa dinâmica fina; para medidas quantitativas use os arrays float.

**Próximos passos**
1. Rodar em 20+ casos BraTS (`P01_CASO`) e reportar média ± IC por filtro.
2. Usar T1ce e T2 junto do FLAIR (o realce do tumor é muito mais visível no T1ce).
3. Divergência ponderada e por escala (pirâmide).
4. Exportar malhas de isossuperfície (marching cubes) da lesão para o site.
""")

# ---------------------------------------------------------------------------
md(r"""
## 15. Estúdio 3D interativo

**O que faz:** embute aqui, dentro do Jupyter, o **Estúdio 3D** do site (`web/estudio.html`), que lê
os arquivos exportados nas seções 13 e 13.1. Nele você pode:

| Área | O que dá para fazer |
|---|---|
| **Dados** | usar este caso BraTS, ou **arrastar um `.nii`/`.nii.gz`** (e a segmentação) ou uma **série DICOM** |
| **Cortes** | ortogonal, oblíquo, caixa, esfera (*keyhole*) e octante — com "tampa" mostrando o tecido no corte |
| **Render** | volume (DVR), MIP, superfície iluminada e **malhas do tumor** desta seção |
| **Filtros** | gaussiano, mediana, Perona-Malik, unsharp, Sobel, LoG, gama, equalização, Otsu — no navegador, em qualquer arquivo — e os filtros deste notebook |
| **Tumor** | ligar/desligar edema, realce e necrose; volume em mL |

**Pré-requisito:** o servidor do site rodando. Num terminal:

```bash
cd ~/portfolio-biomed-visao/web && npm install && npm run dev -- --port 5174
```

**Resultado esperado:** o Estúdio aparece abaixo. Se aparecer "conexão recusada", o servidor não está
rodando — inicie com o comando acima e rode a célula de novo.
""")
code(r"""
from IPython.display import IFrame, Markdown, display
import urllib.request

URL_ESTUDIO = "http://localhost:5174/estudio.html"
try:
    urllib.request.urlopen(URL_ESTUDIO, timeout=2)
    display(Markdown(f"Estúdio ativo — também em tela cheia: [{URL_ESTUDIO}]({URL_ESTUDIO})"))
    display(IFrame(URL_ESTUDIO, width="100%", height=820))
except Exception as erro:
    print(f"Servidor do site não respondeu em {URL_ESTUDIO} ({erro}).")
    print("Inicie com:  cd ~/portfolio-biomed-visao/web && npm run dev -- --port 5174")
""")

# ---------------------------------------------------------------------------
nb = nbf.v4.new_notebook()
nb.metadata.update({
    "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
    "language_info": {"name": "python"},
})
nb.cells = [nbf.v4.new_markdown_cell(t) if k == "md" else nbf.v4.new_code_cell(t) for k, t in celulas]
SAIDA.parent.mkdir(parents=True, exist_ok=True)
nbf.write(nb, SAIDA)
print(f"Notebook gravado em {SAIDA} ({len(celulas)} células)")
