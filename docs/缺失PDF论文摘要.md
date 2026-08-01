# 无 PDF 论文的摘要备份（唐玉超优化算法图谱）

> 整理日期：2026-08-01  
> 对象：`data/pdf-manifest.json` 中 `missing` 的 5 篇（站点无法提供 PDF 阅读的论文）。  
> 说明：优先保存出版社/学术库的原文摘要；A26 为书章节，各公开来源均无摘要，改用本地结构化精读要点替代并已标注。

| ID | 年份 | 题目 | 期刊/来源 | 摘要来源 |
|---|---:|---|---|---|
| A3 | 2026 | Variable selection of higher-order partially functional linear multiple varying coefficient spatial autoregressive model | Communications in Statistics - Theory and Methods, 55(3), 728-765 | Semantic Scholar 摘要记录（第三人称转述版；tandfonline 原文页 403、Crossref 无摘要字段） |
| A12 | 2025 | A novel adaptive non-convex TV^{p,q} model in image restoration | Inverse Problems and Imaging, 19(4), 734-763 | AIMS《Inverse Problems and Imaging》官方文章页（原文摘要） |
| A26 | 2023 | Convergence Analysis of a Relaxed Inertial Alternating Minimization Algorithm with Applications | Advanced Mathematical Analysis and its Applications, book chapter, 363-389 | 本地 Grok 精读（无公开摘要） |
| A37 | 2021 | Preconditioned Douglas-Rachford type primal-dual method for solving composite monotone inclusion problems with applications | Inverse Problems and Imaging, 15(4), 787-825 | Semantic Scholar（原文摘要） |
| A43 | 2019 | Primal-dual algorithm to solve the constrained second-order total generalized variational model for image denoising | Journal of Electronic Imaging, 28(4), 043017 | Semantic Scholar（原文摘要） |

---

## A3 · Variable selection of higher-order partially functional linear multiple varying coefficient spatial autoregressive model

- **年份**：2026
- **作者**：Lin Wu, Yang Zhao, Yuchao Tang, Fuzhou Dong, Daojun Zhu
- **期刊/来源**：Communications in Statistics - Theory and Methods, 55(3), 728-765
- **DOI**：[10.1080/03610926.2025.2505984](https://doi.org/10.1080/03610926.2025.2505984)

**Abstract**（来源：Semantic Scholar 摘要记录（第三人称转述版；tandfonline 原文页 403、Crossref 无摘要字段））

> The research addresses variable selection in a higher-order functional linear model with infinite-dimensional predictors and scalar variates. The authors propose selecting significant spatial lags and explanatory variables in nonparametric components using B-spline basis, functional principal component analysis, and group SCAD/MCP algorithms. Under appropriate conditions, the method achieves oracle property convergence rates and consistently removes noise terms while estimating nonzero components as efficiently as the true model would. Monte Carlo simulations validate the approach.

---

## A12 · A novel adaptive non-convex TV^{p,q} model in image restoration

- **年份**：2025
- **作者**：Bao Chen, Yuchao Tang, Xiaohua Ding
- **期刊/来源**：Inverse Problems and Imaging, 19(4), 734-763
- **DOI**：[10.3934/ipi.2024052](https://doi.org/10.3934/ipi.2024052)

**Abstract**（来源：AIMS《Inverse Problems and Imaging》官方文章页（原文摘要））

> In this paper, we propose a novel adaptive non-convex TV^{p, q} model. The model combines a non-convex regularization with a convex regularization, which can inherit the advantages of the two regularizations, and has a remarkable effect in enhancing image edges and avoiding over-smooth. Simultaneously, the model can eliminate the staircase effect. Moreover, we extend the model to an adaptive form which divides the image into a edge region and a piecewise constant region. In this model, the parameters adaptively change. In terms of algorithm, we employ the iterative support shrinking algorithm to solve these two proposed models. The convergence is also established. Experimental results show that the new non-convex TV^{p, q} model and algorithm are effective for image restoration.

---

## A26 · Convergence Analysis of a Relaxed Inertial Alternating Minimization Algorithm with Applications

- **年份**：2023
- **作者**：Yuchao Tang, Yang Yang, Jigen Peng
- **期刊/来源**：Advanced Mathematical Analysis and its Applications, book chapter, 363-389
- **DOI**：[10.1201/9781003388678-21](https://doi.org/10.1201/9781003388678-21)

**摘要**：各公开来源（Semantic Scholar / Crossref / 出版社页面）均未提供该书章节摘要，出版社页面返回 403。以下为本地 Grok 精读（`paper-insights.json`）要点，**非出版社原文摘要**，仅供参考：

- **一句话贡献**：在仅有摘要的条件下，可确认本文面向复合优化问题，通过构造原始对偶或算子分裂类算法以降低求解复杂度；更细的方法与结论无法从本地材料核实。
- **研究问题**：复合优化问题求解复杂度偏高，需要更有效的原始对偶或算子分裂型算法框架。
- **核心方法**：摘要仅表明构造原始对偶或算子分裂算法；结合标题，可推断涉及松弛惯性交替最小化（relaxed inertial AMA），但具体算法形式与参数条件本地不可核实。
- **主要发现**：
  - 摘要层面：以原始对偶/算子分裂思路处理复合优化，意在降低求解复杂度。
  - 标题层面：关注松弛惯性交替最小化算法的收敛性分析及其应用。
  - 全文缺失，无法核实具体收敛定理、数值结果与应用场景细节。
  - 与前序松弛 AMA、原始对偶不动点工作的精确增量边界，无法在目标原文中定位。
- **理论保证**：本地仅有摘要与标题，未提供可核对的收敛定理、假设条件或收敛速率陈述；理论保证证据不足。
- **实验/算例**：本地材料未给出实验设置、数据集、对比算法或数值表；应用仅见于标题表述，细节不可核实。

---

## A37 · Preconditioned Douglas-Rachford type primal-dual method for solving composite monotone inclusion problems with applications

- **年份**：2021
- **作者**：Yixuan Yang, Yuchao Tang, Meng Wen, Tieyong Zeng
- **期刊/来源**：Inverse Problems and Imaging, 15(4), 787-825
- **DOI**：[10.3934/ipi.2021014](https://doi.org/10.3934/ipi.2021014)

**Abstract**（来源：Semantic Scholar（原文摘要））

> This paper is concerned with the monotone inclusion involving the sum of a finite number of maximally monotone operators and the parallel sum of two maximally monotone operators with bounded linear operators. To solve this monotone inclusion, we first transform it into the formulation of the sum of three maximally monotone operators in a proper product space. Then we derive two efficient iterative algorithms, which combine the partial inverse method with the preconditioned Douglas-Rachford splitting algorithm and the preconditioned proximal point algorithm. Furthermore, we develop an iterative algorithm, which relies on the preconditioned Douglas-Rachford splitting algorithm without using the partial inverse method. We carefully analyze the theoretical convergence of the proposed algorithms. Finally, in order to demonstrate the effectiveness and efficiency of these algorithms, we conduct numerical experiments on a novel image denoising model for salt-and-pepper noise removal. Numerical results show the good performance of the proposed algorithms.

---

## A43 · Primal-dual algorithm to solve the constrained second-order total generalized variational model for image denoising

- **年份**：2019
- **作者**：Xinwei Liu, Yuchao Tang, Yixuan Yang
- **期刊/来源**：Journal of Electronic Imaging, 28(4), 043017
- **DOI**：[10.1117/1.jei.28.4.043017](https://doi.org/10.1117/1.jei.28.4.043017)

**Abstract**（来源：Semantic Scholar（原文摘要））

> The variational method, which is a popular approach for image denoising, aims to estimate the original image from a noisy or corrupted image. To consider the constraints of image pixel values fully, our study investigates a constrained second-order total generalized variational (TGV) model, which includes non-negative and bounded constraints as a special case. By adopting an equivalent definition of the second-order TGV, we transform the proposed constrained minimization problem into a minimization of the sum of two convex functions, where one is composed of a linear transformation. Subsequently, we employ the relaxed primal-dual proximity algorithm to solve it. The advantage of the obtained algorithm is that it is matrix-inversion free and does not involve any subproblem. Numerical results demonstrate that the performance of the constrained TGV model is slightly better than that of the unconstrained model.

