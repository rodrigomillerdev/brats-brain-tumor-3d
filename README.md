# BraTS Project · Tumor cerebral em 3D

Uma ressonância real de glioma (BraTS 2020), processada de ponta a ponta num Jupyter Notebook e aberta num laboratório 3D que roda no navegador.

**[Ver o site →](https://braintumorbrats.netlify.app)** · **[Abrir o laboratório 3D →](https://braintumorbrats.netlify.app/estudio)**

![Cérebro 3D com o tumor destacado dando uma volta completa no site](docs/media/cerebro.webp)

`Python` · `nibabel` · `pydicom` · `SimpleITK` · `scikit-image` · `React` · `Three.js` · `GSAP` · `Tailwind`

> Projeto educacional. Não é dispositivo médico nem apoio à decisão clínica.

## O que foi feito

O notebook [`01_rm_nifti_dicom_topografia_3d.ipynb`](notebooks/01_rm_nifti_dicom_topografia_3d.ipynb) lê o volume em NIfTI, converte para DICOM e testa 10 filtros clássicos sobre as 4 sequências (T1, T1ce, T2, FLAIR). Cada célula de código tem uma explicação antes.

1. **Leitura e normalização:** NIfTI e DICOM, e normalização de intensidade.
2. **Correção de viés (N4)** e **redução de ruído** com NLM e Perona-Malik.
3. **Contraste e bordas:** CLAHE, Sobel, Scharr, LoG, Canny e LBP.
4. **Mapa de divergência:** mede onde os filtros discordam entre si.
5. **Volumetria e malhas 3D** de cada sub-região do tumor, exportadas para o site.

| Resultado | Valor |
|---|---|
| Volume do tumor (edema + realce + necrose) | **211,6 mL**: 168,3 + 27,8 + 15,6 |
| Melhor detector de borda do tumor (Sobel) | AUROC **0,886** |
| CLAHE antes da segmentação ingênua | Dice cai de **0,86 para 0,51** |
| Bordas contestadas: fronteira do tumor × interior homogêneo | **13,8 %** × **2,0 %** |

A ordem dos filtros muda o resultado. Equalizar o contraste antes de segmentar derruba o Dice, e as bordas em que os filtros discordam aparecem muito mais na fronteira do tumor que no tecido homogêneo. As fronteiras entre tecidos sadios também são contestadas (41,5 %), então a divergência indica uma leitura difícil, não a presença de lesão.

### Segmentação do tumor

As três sub-regiões anotadas no BraTS, percorrendo as fatias axial, coronal e sagital do volume real.

![Fatias axial, coronal e sagital com edema, tumor realçante e necrose destacados](docs/media/segmentacao.webp)

### Filtros e mapas

A mesma fatia passando pelos filtros do notebook, até o mapa de divergência, com o contorno do tumor sobreposto nos mapas.

![Fatia axial passando pelos filtros, do original ao mapa de divergência](docs/media/filtros.webp)

<details>
<summary>Figura estática do consenso e da divergência</summary>

![Consenso e divergência entre filtros](docs/img/p01_divergencia.png)

</details>

## Laboratório 3D

Renderização volumétrica no navegador com Three.js. Você pode abrir os dados do notebook ou qualquer `.nii` ou pasta DICOM do seu computador, e nada sai da sua máquina.

![Laboratório 3D alternando entre os cortes ortogonal, oblíquo, caixa, keyhole e octante](docs/media/laboratorio.webp)

- 5 tipos de corte (ortogonal, oblíquo, caixa, keyhole e octante), com tampa colorida na face cortada.
- 9 filtros 3D (gaussiano, mediana, Perona-Malik, unsharp, Sobel, LoG, Otsu, gama e equalização) rodando num Web Worker, além de mapas de cor e janelamento.
- Fatias axial, coronal e sagital sincronizadas com a mira.
- Malhas do tumor por sub-região e exportação em PNG.

Vídeos em MP4: [cérebro](docs/media/cerebro.mp4) · [segmentação](docs/media/segmentacao.mp4) · [filtros](docs/media/filtros.mp4) · [laboratório 3D](docs/media/laboratorio.mp4)

| O projeto | Visualizador de filtros |
|---|---|
| ![Seção do projeto com a volumetria](docs/img/site_projeto.png) | ![Visualizador com fatias e filtros](docs/img/site_laboratorio.png) |

<details>
<summary>Figuras do notebook</summary>

| | |
|---|---|
| ![As 4 sequências do BraTS](docs/figuras/02_sequencias_brats.png) | ![Correção de viés N4](docs/figuras/05_n4.png) |
| ![Redução de ruído](docs/figuras/06_ruido.png) | ![Bordas e textura](docs/figuras/08_bordas_textura.png) |
| ![Cortes 3D](docs/figuras/12_cortes.png) | ![Malhas do tumor](docs/figuras/13_malhas_tumor.png) |

</details>

## Como rodar

```bash
pip install -r requirements.txt
jupyter notebook notebooks/01_rm_nifti_dicom_topografia_3d.ipynb
```

O notebook baixa o BraTS 2020 com `kagglehub`, o que exige uma conta no Kaggle. Sem os dados, ele roda com um volume sintético. O notebook já vem executado, então dá para ler sem rodar.

```bash
cd web
npm install
npm run dev        # site em http://localhost:5173 e laboratório em /estudio.html
```

## Estrutura

```
notebooks/   notebook do projeto (gerado por tools/build_nb01.py)
docs/        imagens, vídeos do README e figuras exportadas pelo notebook
web/         site e laboratório 3D (Vite + React + Three.js)
web/public/data/p01/   volumes e malhas exportados pelo notebook
```

## Limitações

- Um paciente só (BraTS20_Training_001). Os números ilustram o método, não valem como estatística populacional.
- A segmentação usada nas métricas é a anotação do próprio BraTS. A segmentação "ingênua" serve só para comparar filtros, não é um modelo.
- As métricas de borda comparam com a fronteira anotada, que tem a sua própria variação entre avaliadores.

## Dados e citação

**BraTS 2020**: Menze et al., *IEEE TMI* 2015; Bakas et al., *Scientific Data* 2017; Bakas et al., arXiv:1811.02629. Dados obtidos via [Kaggle](https://www.kaggle.com/datasets/awsaf49/brats20-dataset-training-validation).

Os volumes originais não estão neste repositório. Só entraram os derivados reduzidos (128×128×96, 8 bits) que o site usa.

---

Desenvolvido por **Rodrigo Miller** · [github.com/rodrigomillerdev](https://github.com/rodrigomillerdev) · veja também [COVID-19 · UTI e incerteza](https://github.com/rodrigomillerdev/covid-icu-uncertainty).
