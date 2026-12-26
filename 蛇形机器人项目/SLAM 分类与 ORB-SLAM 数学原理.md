# SLAM 分类与 ORB-SLAM 数学原理

资料核对日期：2026-12-26。本文中的“ORB-SLAM”默认指 2015 年的**单目原版**；ORB-SLAM2、ORB-SLAM3 的新增能力会单独标明。

> [!summary] 先抓住主线
> SLAM 同时估计传感器在环境中的位姿和环境地图。ORB-SLAM 使用 ORB 图像特征建立跨帧对应，以重投影误差优化相机位姿和稀疏三维地图点，再通过地点识别与回环约束修正长期漂移。

## 1. 背景：SLAM 到底在求什么

机器人走进未知环境时，地图未知；但要把每次观测放到同一张地图，又必须知道传感器的位姿。这是“定位”和“建图”相互依赖的原因。形式上，希望从截至时刻 $t$ 的观测 $\mathbf z_{0:t}$ 和运动相关信息 $\mathbf u_{0:t}$ 中，估计轨迹 $\mathbf x_{0:t}$ 与地图 $\mathcal M$：

$$
p(\mathbf x_{0:t},\mathcal M\mid\mathbf z_{0:t},\mathbf u_{0:t}).
$$

传感器可以是相机、激光雷达、IMU、轮速计等。常见系统由**前端**（提取和关联观测、给出初始运动估计）、**后端**（联合优化位姿和地图）、**回环检测**（识别曾到过的地点）及**地图维护**组成。视觉里程计（VO）主要估计连续运动；SLAM 进一步维护可重访的地图，并利用历史观测抑制漂移。两者在工程系统中的边界可以有交叉。[ORB-SLAM3 论文：引言](https://arxiv.org/pdf/2007.11898)

### 1.1 当前 SLAM 的常见类型

下表是**不同的分类维度**，不是互斥的算法名单。同一系统可以同时属于多个类别。

| 维度 | 类型 | 核心特点 |
| --- | --- | --- |
| 传感器 | 2D/3D 激光 SLAM | 直接测距；2D 常用于近似平面导航，3D 可表达立体几何；几何重复或缺少结构时也会退化。 |
| 传感器 | 视觉 SLAM：单目、双目、RGB-D、鱼眼/多目 | 相机轻且提供纹理。单目无绝对尺度；双目与 RGB-D 可以获得度量深度，但受基线、测距范围和传感器工作条件限制。 |
| 传感器 | 视觉惯性、激光惯性、多传感器融合 | 例如 VIO、LIO、激光-视觉-惯性 SLAM；IMU 提供短时运动约束，其他传感器补足几何或纹理信息。 |
| 视觉前端 | 特征法、直接法、半直接法 | 特征法最小化特征点几何误差，ORB-SLAM 属于此类；直接法用像素亮度误差；半直接法结合两类信息。 |
| 后端 | 滤波法、图优化/平滑法 | EKF、粒子滤波等递推更新；因子图、位姿图和 BA 优化一段或全部历史。混合架构也很常见。 |
| 地图 | 稀疏、半稠密、稠密 | 稀疏特征点适合定位；稠密点云、体素、表面更适合测量、避障和显示。地图密度与传感器类别不是同一维度。 |
| 环境与任务 | 静态、动态、语义、协同、多会话 SLAM | 动态方法处理移动物体；语义方法给地图加对象或类别信息；协同与多会话方法融合跨机器人或跨时间的地图。 |
| 新型地图表示 | 神经隐式表示、3D Gaussian Splatting（3DGS） | 研究中用于高质量几何/外观重建和新视角渲染；实时性、内存和部署难度依具体系统而异。 |

例如，ORB-SLAM3 可同时是视觉、视觉惯性、特征法、图优化、稀疏地图和多地图 SLAM。分类依据参考[多传感器 SLAM 综述](https://link.springer.com/article/10.1007/s10462-025-11187-w)、[2D 激光 SLAM 综述](https://www.mdpi.com/2072-4292/17/7/1214)、[语义 3DGS SLAM 示例](https://www.ecva.net/papers/eccv_2024/papers_ECCV/papers/04516.pdf)。

## 2. ORB-SLAM 的提出背景、版本与应用

原版由 Raúl Mur-Artal、J. M. M. Montiel、Juan D. Tardós 提出，发表于 2015 年的 *IEEE Transactions on Robotics*。更早的 PTAM 已证明“跟踪”和“建图”分线程、用关键帧做 BA 有效，但大范围回环、自动初始化与重定位仍有限。ORB-SLAM 把 ORB 特征贯穿跟踪、建图、重定位和回环，并通过共视图组织局部地图，通过词袋检索旧地点。原版有**跟踪、局部建图、回环闭合**三条主线程。[ORB-SLAM 原论文](https://arxiv.org/abs/1502.00956)

| 版本 | 支持的主要输入 | 新增的关键能力 |
| --- | --- | --- |
| ORB-SLAM（2015） | 单目 | 自动初始化、局部 BA、地点识别、$Sim(3)$ 回环纠正；地图为未知米制尺度的稀疏点。 |
| ORB-SLAM2（2017） | 单目、双目、RGB-D | 双目和 RGB-D 提供度量尺度；支持地图复用和纯定位模式。核心建图仍是稀疏特征点。 |
| ORB-SLAM3（2021） | 单目、双目、RGB-D；部分配置可配 IMU；针孔/鱼眼模型 | 视觉惯性联合优化、惯性初始化、多地图创建与合并。 |

**应用范围**：室内外移动机器人、无人机、手持扫描、AR/VR、巡检等需要实时相机轨迹和可重访地图的任务。使用 ORB-SLAM 得到的稀疏点图不能直接当作完整占据地图或可碰撞表面；这些任务还需要深度/激光建图或表面重建。ORB-SLAM2 论文展示的 RGB-D 彩色点云是按估计位姿回投影深度图的结果，不代表系统内置了稠密融合地图。[ORB-SLAM2 论文](https://arxiv.org/abs/1610.06475)；[ORB-SLAM3 论文](https://arxiv.org/abs/2007.11898)

## 3. 数学基础：位姿、投影与“尺度不可观”

规定 $\mathbf X_w\in\mathbb R^3$ 为世界坐标中的地图点，$\mathbf T_{cw}\in SE(3)$ 把世界点变换到相机坐标：

$$
\mathbf X_c=\mathbf R_{cw}\mathbf X_w+\mathbf t_{cw},
\qquad
\mathbf T_{cw}=
\begin{bmatrix}\mathbf R_{cw}&\mathbf t_{cw}\\0&1\end{bmatrix}.
$$

去畸变后的针孔相机投影是：

$$
\mathbf u=\pi(\mathbf X_c)=
\begin{bmatrix}
f_x X_c/Z_c+c_x\\
f_y Y_c/Z_c+c_y
\end{bmatrix},\qquad
\mathbf K=
\begin{bmatrix}
f_x&0&c_x\\0&f_y&c_y\\0&0&1
\end{bmatrix}.
$$

其中 $f_x,f_y$ 是以像素为单位的焦距，$c_x,c_y$ 是主点。实际运行还要考虑镜头畸变、相机外参、RGB 与深度的对齐和时间戳。

**单目尺度不可观的推导**：取任意 $s>0$，把所有三维点和相机平移同时乘 $s$，投影中的 $X_c/Z_c$ 与 $Y_c/Z_c$ 不变。因此仅凭单目图像，无法区分“场景很小、相机移动很短”与“场景整体放大、移动也放大”。单目地图有全局 $Sim(3)$ 规范自由度（3 个旋转、3 个平移、1 个尺度）；工程上固定第一帧及选定初始尺度。回环能校正**相对尺度漂移**，但不会凭空给出米制距离。双目基线、可靠深度或充分激励下的 IMU 融合可提供度量信息。[ORB-SLAM2 论文：单目与双目差别](https://arxiv.org/pdf/1610.06475)

## 4. ORB 特征的数学原理

“ORB”来自 Oriented FAST and Rotated BRIEF。它使特征提取、二进制描述与匹配足够快，适合逐帧定位。

1. **FAST 检测角点**：对候选像素，在周围圆环上寻找与中心亮度差超过阈值的连续像素。ORB-SLAM 在图像金字塔的多个尺度寻找角点，使特征具有一定尺度适应性。
2. **估计方向**：图像块的灰度矩为 $m_{pq}=\sum_{x,y}x^p y^q I(x,y)$；从中心指向灰度质心的方向给出 $\theta=\operatorname{atan2}(m_{01},m_{10})$。
3. **旋转 BRIEF 描述子**：把采样点对按 $\theta$ 旋转，每一位用亮度比较 $b_k=[I(\mathbf p_k)<I(\mathbf q_k)]$ 得到。ORB-SLAM 使用 256 位 ORB 描述子。两个描述子的匹配代价是汉明距离 $d_H(\mathbf a,\mathbf b)=\sum_k(a_k\oplus b_k)$。

ORB 特征能适应一定程度的平面旋转与尺度变化，但不能保证在任意视角、严重模糊、无纹理或重复纹理下正确匹配。所以还需 RANSAC、极线关系和重投影检验。原理见[ORB 特征原论文](https://mlanthology.org/iccv/2011/rublee2011iccv-orb/)及[ORB-SLAM 原论文](https://arxiv.org/abs/1502.00956)。

## 5. 单目初始化：从二维对应恢复初始三维地图

一张图不能确定每个像素的深度。原版在两帧 ORB 对应 $\tilde{\mathbf u}_1\leftrightarrow\tilde{\mathbf u}_2$ 上，同时用 RANSAC 估计单应矩阵 $H$ 和基础矩阵 $F$：

$$
\tilde{\mathbf u}_2\sim\mathbf H\tilde{\mathbf u}_1,\qquad
\tilde{\mathbf u}_2^{\mathsf T}\mathbf F\tilde{\mathbf u}_1=0.
$$

$H$ 能解释平面场景与小视差配置；$F$ 是一般两视图极几何。标定后，本质矩阵满足

$$
\mathbf E=\mathbf K^{\mathsf T}\mathbf F\mathbf K=[\mathbf t]_{\times}\mathbf R.
$$

论文分别按双向转移误差为 $H$、$F$ 打分，算 $R_H=S_H/(S_H+S_F)$；若 $R_H>0.45$ 则选 $H$，否则选 $F$。**0.45 是原版实现的经验阈值**。由 $F$ 得 $E$ 后分解出候选 $\mathbf R,\mathbf t$；由 $H$ 也会得到多个候选。系统逐一三角化，检查点是否在两个相机前方、视差是否足够、重投影误差是否小。解不明确时继续等待，而不是强行初始化。[ORB-SLAM 原论文第 IV 节](https://arxiv.org/pdf/1502.00956)

三角化的线性形式是：令两帧投影矩阵 $\mathbf P_i=\mathbf K[\mathbf R_i\mid\mathbf t_i]$，三维齐次点 $\tilde{\mathbf X}$ 满足 $\tilde{\mathbf u}_i\times\mathbf P_i\tilde{\mathbf X}=0$。把两帧方程堆成 $\mathbf A\tilde{\mathbf X}=0$，取 $\mathbf A$ 最小奇异值对应的向量，再用 BA 精修。几乎纯旋转或极小视差使深度不稳定，这正是管道中仅沿轴向缓慢前进时需要重点检查的情况。

## 6. 跟踪、BA 与局部建图

跟踪线程对每帧提取 ORB；先用上一帧或运动模型给位姿初值，把已知三维地图点与当前二维角点关联，求当前相机位姿；随后从**共视图**取附近关键帧与地图点，再投影搜索、优化一次。跟踪失败时，使用词袋地点检索候选关键帧并进行几何重定位。局部建图线程从新关键帧三角化新点、做局部 BA、剔除不稳定点与冗余关键帧。[ORB-SLAM 原论文第 III、V、VI 节](https://arxiv.org/abs/1502.00956)

设关键帧 $i$ 观测到地图点 $j$ 的像素坐标为 $\mathbf u_{ij}$，**重投影残差**定义为：

$$
\mathbf e_{ij}
=\mathbf u_{ij}-\pi(\mathbf T_{cw,i}\mathbf X_{w,j}).
$$

ORB-SLAM 优化的基本目标可写成

$$
\min_{\{\mathbf T_{cw,i},\mathbf X_{w,j}\}}
\sum_{(i,j)\in\mathcal O}
\rho_H\!\left(
\mathbf e_{ij}^{\mathsf T}\mathbf\Sigma_{ij}^{-1}\mathbf e_{ij}
\right),
$$

其中 $\mathcal O$ 是有效观测集合，$\mathbf\Sigma_{ij}$ 描述特征尺度对应的测量不确定性，$\rho_H$ 是 Huber 稳健核，用来降低离群匹配的影响。

- **仅位姿优化**：固定地图点，只优化当前相机位姿，供每帧跟踪使用。
- **局部 BA**：优化当前关键帧、共视邻居与相关地图点；把外围仍能看到这些点的关键帧固定，防止局部解任意漂移。
- **全局 BA**：对更大范围的关键帧和地图点联合优化，计算更贵。

为什么要迭代？投影含除法 $X/Z$，旋转又属于非线性流形。令 $\mathbf X_c=(X,Y,Z)^{\mathsf T}$，对相机位姿做左侧小扰动 $\delta\boldsymbol\xi=(\delta\boldsymbol\rho,\delta\boldsymbol\phi)$，有

$$
\delta\mathbf X_c\simeq
\begin{bmatrix}\mathbf I&-[\mathbf X_c]_\times\end{bmatrix}
\delta\boldsymbol\xi,\qquad
\mathbf J_\pi=
\begin{bmatrix}
f_x/Z&0&-f_xX/Z^2\\
0&f_y/Z&-f_yY/Z^2
\end{bmatrix}.
$$

因此“预测像素”对位姿的雅可比为 $\mathbf J_\pi[\mathbf I\;-\![\mathbf X_c]_\times]$；残差若定义为“观测减预测”，雅可比取负号。线性化之后解正规方程，使用 Levenberg–Marquardt 反复更新。BA 的矩阵非常稀疏，因为一帧只观测地图中的少量点；可用 Schur 补先消去点变量，再求相机增量。原版的具体优化由 g2o 实现。[ORB-SLAM 原论文附录：非线性优化](https://arxiv.org/pdf/1502.00956)

共视图中，两关键帧共享地图点才连边，边权为共享点数。它把计算限制在当前附近；回环所用的 Essential Graph 则取生成树、强共视边和回环边，让全局纠偏保持可计算。[ORB-SLAM 原论文第 III 节](https://arxiv.org/pdf/1502.00956)

## 7. 回环：从地点识别到 $Sim(3)$ 位姿图

ORB 描述子被量化成“视觉词”，词袋数据库（DBoW2）先召回外观相似的历史关键帧；再以特征对应和三维几何验证候选回环。原版单目在两侧地图点间估计相似变换

$$
\mathbf S(\mathbf X)=s\mathbf R\mathbf X+\mathbf t,\qquad \mathbf S\in Sim(3),
$$

其中 $s$ 能显式表示累计尺度漂移。将回环约束加入 Essential Graph 后，位姿图边残差可写作

$$
\mathbf e_{ij}=
\log_{Sim(3)}
\left(\mathbf S_{ij}\mathbf S_{jw}\mathbf S_{iw}^{-1}\right),
\qquad
\min_{\{\mathbf S_{iw}\}}
\sum_{(i,j)}\mathbf e_{ij}^{\mathsf T}\mathbf\Lambda_{ij}\mathbf e_{ij}.
$$

优化把误差分摊到图中的关键帧，再修正地图点并融合重复点。**地点识别只是提出候选，几何验证才决定是否闭环**；错误回环可能把整张图拉坏。[ORB-SLAM 原论文第 VII 节与附录](https://arxiv.org/pdf/1502.00956)

## 8. ORB-SLAM3 视觉惯性的数学扩展

有 IMU 时，每关键帧状态包括机体位姿、速度、陀螺仪偏置和加速度计偏置：

$$
\mathcal S_i=(\mathbf R_i,\mathbf p_i,\mathbf v_i,\mathbf b_i^g,\mathbf b_i^a).
$$

IMU 高频数据在两帧间预积分成 $\Delta\mathbf R_{ij},\Delta\mathbf v_{ij},\Delta\mathbf p_{ij}$，并传播协方差。忽略符号约定差异，其核心残差是：

$$
\begin{aligned}
\mathbf r_R&=\log\!\left(\Delta\mathbf R_{ij}^{\mathsf T}\mathbf R_i^{\mathsf T}\mathbf R_j\right),\\
\mathbf r_v&=\mathbf R_i^{\mathsf T}(\mathbf v_j-\mathbf v_i-\mathbf g\Delta t)-\Delta\mathbf v_{ij},\\
\mathbf r_p&=\mathbf R_i^{\mathsf T}(\mathbf p_j-\mathbf p_i-\mathbf v_i\Delta t-\tfrac12\mathbf g\Delta t^2)-\Delta\mathbf p_{ij}.
\end{aligned}
$$

后端联合最小化视觉重投影残差、IMU 残差以及偏置约束。ORB-SLAM3 初始化要估计单目尺度、重力方向、速度与偏置。**装上 IMU 不等于在任何运动下都能稳定恢复尺度**；仍需足够运动激励、相机–IMU 外参标定和时间同步。[ORB-SLAM3 论文第 V 节](https://arxiv.org/pdf/2007.11898)

## 9. 对蛇形机器人项目的具体意义

目前本目录的 [[关于在当前的工程启动RTAB图像]] 记录了 Orbbec 相机发布彩色图、深度图和相机内参，并用 RGB-D 输入启动 RTAB-Map。它是**现有项目配置**；ORB-SLAM 是本笔记分析的另一类实现，可作为评估对象，不能把二者当成同一个程序。

| 项目条件/目标 | 对 ORB-SLAM 的影响 | 建议验证的内容 |
| --- | --- | --- |
| 管道、狭缝、光滑壁面或重复纹理 | ORB 特征少，且相似位置容易误匹配；单目沿管轴运动可能缺少可靠视差。 | 在真实运动视频上统计特征数、跟踪丢失率、回环误检和初始化时间。 |
| 头部周期摆动、快速转向、机身遮挡 | 图像模糊、视角突变和自遮挡会减少有效对应。 | 评估头部稳定、曝光时间、照明位置；必要时结合 IMU。 |
| 需要米制的缺陷位置 | 原版单目没有绝对尺度。 | 优先评估已标定的 RGB-D、双目或视觉惯性；检查 Orbbec 深度在目标距离和材质上的实际有效率。 |
| 需要整条机器人在地图中的形状 | 视觉 SLAM 直接估计的是**相机位姿**。 | 标定相机到头部的外参，再用关节角和正运动学求各节位姿；接触滑移仍需额外估计。 |
| 需要避障/管壁表面地图 | ORB-SLAM 内置图主要用于定位，点很稀疏。 | 另外融合深度点云、占据栅格或表面重建；把缺陷观测与相机位姿关联。 |

上述判断必须在目标管道和实际光照下验证。已有研究报告，特征稀少的下水管中 ORB-SLAM3 可能频繁失去跟踪；另有蛇形机器人工作通过步态调整和头部稳定改善视觉 SLAM。[管道定位研究](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2023.1150508/full)；[蛇形机器人步态与 SLAM 研究](https://www.mdpi.com/2313-7673/9/11/710)

## 10. 复习提纲

**ORB 特征提取 → 两视图初始化与三角化 → 每帧 3D–2D 跟踪 → 关键帧局部 BA → 词袋候选回环与几何验证 → $Sim(3)$ 位姿图纠漂移。**

理解每一步时始终分清：观测是二维像素 $\mathbf u$，地图点是三维坐标 $\mathbf X_w$，相机位姿是 $SE(3)$ 变换；原版纯单目还没有米制尺度。

## 参考资料

1. Mur-Artal, Montiel, Tardós. [ORB-SLAM: a Versatile and Accurate Monocular SLAM System](https://arxiv.org/abs/1502.00956). *IEEE T-RO*, 2015.
2. Rublee et al. [ORB: An Efficient Alternative to SIFT or SURF](https://mlanthology.org/iccv/2011/rublee2011iccv-orb/). *ICCV*, 2011.
3. Mur-Artal, Tardós. [ORB-SLAM2: an Open-Source SLAM System for Monocular, Stereo and RGB-D Cameras](https://arxiv.org/abs/1610.06475). *IEEE T-RO*, 2017.
4. Campos et al. [ORB-SLAM3: An Accurate Open-Source Library for Visual, Visual-Inertial and Multi-Map SLAM](https://arxiv.org/abs/2007.11898). *IEEE T-RO*, 2021.
5. [ORB-SLAM3 官方代码仓库](https://github.com/UZ-SLAMLab/ORB_SLAM3).
