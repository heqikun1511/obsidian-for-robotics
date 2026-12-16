# Hopf CPG：从数学推导到蛇形机器人关节控制

本文以 SnakeSys 的 Hopf CPG 为参考，推导单振荡器、稳定周期运动、相位耦合网络、蛇形行波和数值实现。源码分析日期：2026-12-13。

CPG（Central Pattern Generator，中央模式发生器）是一类节律生成系统。这里人为构造微分方程，再分析它为什么产生周期信号、为什么能协调关节。它不是从机器人动力学中唯一推导出来的控制器。

本文中的稳定性结论针对数学振荡器；机器人是否前进、是否打滑、是否沿指定路线运动，还需要接触与摩擦模型或实际运动反馈。

## 1. 从目标关节运动出发

希望第 $i$ 个关节产生：

$$
q_i(t)=b_i+A_i\cos(\omega t+\delta_i).
$$

| 符号 | 意义 |
|---|---|
| $q_i$ | 关节参考角度 |
| $b_i$ | 摆动中心偏置 |
| $A_i$ | 摆动幅值 |
| $\omega=2\pi f$ | 时间角频率，单位 rad/s；$f$ 单位 Hz |
| $\delta_i$ | 相位偏移 |

直接计算余弦公式可以生成步态；CPG 使用内部状态连续演化生成节律，并通过耦合协调相对相位。

核心几何思路：二维匀速圆周运动投影到一条坐标轴，就得到正弦或余弦信号。先构造具有稳定半径的旋转系统。

## 2. 构造单个 Hopf 振荡器

令一个振荡器的内部状态为 $u,v$：

$$
\begin{aligned}
\dot u&=\lambda\left(\sigma-\frac{u^2+v^2}{\rho^2}\right)u-\omega v,\\
\dot v&=\lambda\left(\sigma-\frac{u^2+v^2}{\rho^2}\right)v+\omega u.
\end{aligned}
$$

| 符号                  | 名称      | 含义                              |
| ------------------- | ------- | ------------------------------- |
| $\(t\)$             | 时间      | 振荡器运行的时间，通常用秒                   |
| $\(u(t)\)$          | 第一个内部状态 | 可以作为关节角度的周期分量                   |
| $\(v(t)\)$          | 第二个内部状态 | 与 \(u\) 配合产生旋转，不是另一个舵机          |
| $\(\dot u,\dot v\)$ | 时间导数    | 分别表示 \(du/dt,dv/dt\)，即两个状态变化的速度 |
| $\(\lambda\)$       | 振幅恢复系数  | 控制振幅向目标值靠近的快慢                   |
| $\(\sigma\)$        | 分岔参数    | 决定是否存在非零稳定振幅，同时影响振幅大小           |
| $\(\rho\)$          | 振幅尺度参数  | 与 \(\sigma\) 一起决定最终摆幅           |
| $\(\omega\)$        | 振荡角频率   | 控制相位推进速度，\(\omega=2\pi f\)      |
| $\(J\)$             | 旋转算子矩阵  | 将状态向量逆时针旋转 \(90^\circ\)         |
| $\(\mathbf z\)$     | 状态向量    | 把 \|                            |

以下先假设参数恒定，且 $\lambda>0,\rho>0,\sigma>0$。产生非静止周期运动还需要 $\omega\ne0$。

$u,v$ 是一个振荡器的两个数学状态，不是两个舵机。通常取其中一个状态生成一个关节的角度。

令：

$$
J=\begin{bmatrix}0&-1\\1&0\end{bmatrix},\qquad
\mathbf z=\begin{bmatrix}u\\v\end{bmatrix}.
$$

则：

$$
\dot{\mathbf z}=
\underbrace{\lambda\left(\sigma-\frac{\|\mathbf z\|^2}{\rho^2}\right)\mathbf z}_{\text{径向恢复}}
+\underbrace{\omega J\mathbf z}_{\text{旋转}}.
$$

下面通过极坐标验证这两个作用。

### 2.1 为什么是这个形式：从「转圈」到「自带固定半径」的推导

上面直接写出了 Hopf 方程。为了看清每一项从哪来，下面从「让一个点转圈」这个最简单的问题，逐步推到极限环形式。

**第一步：怎么让一个点转圈？**

假设平面上有一个点 $(x,y)$，想让它绕原点匀速转圈。最自然的写法是：

$$
\dot x=-\omega y,\qquad \dot y=\omega x.
$$

为什么这样能让它转圈？不必解微分方程，只看一件事：当前位置是 $(x,y)$，速度方向是 $(-\omega y,\omega x)$。这两个向量的点积为：

$$
(x,y)\cdot(-\omega y,\omega x)=-xy\omega+xy\omega=0.
$$

点积为零意味着速度永远垂直于位置向量。速度永远垂直于它到原点的连线，这个点就必然绕原点做圆周运动，$\omega$ 就是转多快。

但这个圆的半径完全由初始位置决定：从半径 1 出发就永远在半径 1 上转，从半径 5 出发就在半径 5 上转，系统自己不会「选择」一个半径。

**第二步：想要一个「自带固定半径」的转圈**

现实中的节律系统（心跳、步态）会自动收敛到一个固定振幅，不管初始状态如何：从大振幅出发会衰减到固定值，从小振幅出发会增长到固定值。

因此要在旋转基础上加一个径向修正力：半径太小时往外推，半径太大时往里拉。设 $r=\sqrt{x^2+y^2}$ 是当前半径，目标半径记为 $r_0$：

- $r<r_0$：给向外的力（让 $r$ 增大）
- $r>r_0$：给向内的力（让 $r$ 减小）
- $r=r_0$：不给径向力

最简单实现这个逻辑的量是：

$$
(r_0^2-r^2).
$$

$r<r_0$ 时为正 → 往外推；$r>r_0$ 时为负 → 往里拉；$r=r_0$ 时为零 → 不管。径向方向的单位向量是 $(x/r,\,y/r)$，所以径向修正力写成：

$$
\alpha(r_0^2-r^2)\frac{x}{r},\qquad \alpha(r_0^2-r^2)\frac{y}{r},
$$

其中 $\alpha>0$ 控制修正强度（推拉多快）。

**第三步：把旋转和径向修正加起来**

$$
\dot x=-\omega y+\alpha(r_0^2-r^2)\frac{x}{r},
\qquad
\dot y=\omega x+\alpha(r_0^2-r^2)\frac{y}{r}.
$$

这个系统已经能工作：会螺旋式靠近半径 $r_0$ 的圆，然后稳定地在上面转。但分母里有 $r$，当 $r\to0$（点跑到原点附近）时，$x/r$、$y/r$ 的方向虽然有限（单位向量），但整个表达式在原点处不光滑，数学上不好处理，数值计算也容易出问题。

**第四步：去掉分母 $r$——关键变形**

把目标半径写成 $r_0=\sqrt{\mu}$，即 $\mu=r_0^2$，于是：

$$
r_0^2-r^2=\mu-(x^2+y^2).
$$

原始径向项 $\alpha(\mu-r^2)\frac{x}{r}$ 和 $\alpha(\mu-r^2)x$ 在「径向行为」上等价：两者都指向径向方向（一个是单位向量方向，一个是位置向量方向），只是大小差一个因子 $r$。而 $r$ 在极限环附近近似等于常数 $\sqrt{\mu}$，所以这个差别只影响收敛速度的绝对值，不影响极限环的位置和稳定性。

把 $\frac{x}{r}$ 换成 $x$、$\frac{y}{r}$ 换成 $y$，得到：

$$
\dot x=\alpha(\mu-r^2)x-\omega y,
\qquad
\dot y=\alpha(\mu-r^2)y+\omega x.
$$

这就是上面的 Hopf 形式：极限环半径都是 $\sqrt{\mu}$、稳定性不变，但表达式光滑、没有分母，在原点附近也良定义。

**第五步：验证它确实能工作**

取极坐标 $x=r\cos\theta$，$y=r\sin\theta$ 代入（机械计算，结果是干净的）：

$$
\dot r=\alpha(\mu-r^2)r,
\qquad
\dot\theta=\omega.
$$

角度方程 $\dot\theta=\omega$ 就是匀速转；半径方程 $\dot r=\alpha r(\mu-r^2)$ 是一维方程：

- $r=0$：$\dot r=0$，原点是不动点（$\mu>0$ 时不稳定）
- $r=\sqrt{\mu}$：$\dot r=0$，这是极限环
- $0<r<\sqrt{\mu}$：$\dot r>0$，半径增大 → 往外螺旋
- $r>\sqrt{\mu}$：$\dot r<0$，半径减小 → 往里螺旋

所以无论从哪里出发，半径都趋向 $\sqrt{\mu}$，然后以角速度 $\omega$ 匀速转圈。极限环存在且稳定，半径 $\sqrt{\mu}$，频率 $\omega$。

**总结：逻辑链与记号对应**

| 推导中的量 | 作用 | 本文（第 2 节）记号 |
|---|---|---|
| $-\omega y,\ \omega x$ | 产生匀速旋转 | $\omega J\mathbf z$ |
| $\alpha(\mu-r^2)x,\ \alpha(\mu-r^2)y$ | 按当前半径自动调节振幅 | $\lambda(\sigma-\frac{\|\mathbf z\|^2}{\rho^2})\mathbf z$ |
| $\alpha$ | 调节收敛快慢 | $\lambda$ |
| $\mu$ | 决定最终振幅的平方 | $\rho^2\sigma$（目标半径 $\rho\sqrt\sigma$） |
| $\omega$ | 决定振荡频率 | $\omega$ |

所以这个公式不是凭空来的，也不是数据拟合，而是「旋转 + 振幅自稳定」这两个需求最简洁的数学表达。每个参数都对应一个直观上可理解的功能。

## 3. 从直角坐标推导振幅与相位方程

令：

$$
u=r\cos\theta,\qquad v=r\sin\theta,\qquad r^2=u^2+v^2.
$$

对 $r^2$ 求导：

$$
2r\dot r=2u\dot u+2v\dot v.
$$

对于 $r>0$：

$$
\dot r=\frac{u\dot u+v\dot v}{r}.
$$

代入原方程：

$$
\begin{aligned}
u\dot u+v\dot v
&=\lambda\left(\sigma-\frac{r^2}{\rho^2}\right)(u^2+v^2)-\omega uv+\omega vu\\
&=\lambda\left(\sigma-\frac{r^2}{\rho^2}\right)r^2.
\end{aligned}
$$

因此：

$$
\boxed{\dot r=\lambda\left(\sigma-\frac{r^2}{\rho^2}\right)r}.
$$

另一方面，由极坐标微分关系：

$$
\dot\theta=\frac{u\dot v-v\dot u}{r^2}.
$$

代入可得：

$$
u\dot v-v\dot u=\omega(u^2+v^2)=\omega r^2,
$$

所以：

$$
\boxed{\dot\theta=\omega}.
$$

旋转项在径向方程中抵消，径向项在相位方程中抵消。两个直角坐标方程因此分解成振幅和相位两个更容易理解的方程。

## 4. 稳态振幅与稳定性

径向平衡点满足：

$$
\lambda\left(\sigma-\frac{r^2}{\rho^2}\right)r=0.
$$

得到：

$$
r=0\quad\text{或}\quad r^*=\rho\sqrt\sigma.
$$

设：

$$
F(r)=\lambda\left(\sigma-\frac{r^2}{\rho^2}\right)r,
\qquad
F'(r)=\lambda\sigma-\frac{3\lambda r^2}{\rho^2}.
$$

在原点：

$$
F'(0)=\lambda\sigma>0,
$$

所以原点不稳定。在非零平衡半径：

$$
F'(r^*)=\lambda\sigma-3\lambda\sigma=-2\lambda\sigma<0,
$$

所以 $r^*$ 是稳定的径向平衡点。直观上：

$$
0<r<r^*\Rightarrow\dot r>0,\qquad
r>r^*\Rightarrow\dot r<0.
$$

### 4.1 振幅收敛的精确解

令 $s=r^2$，则：

$$
\dot s=2\lambda\sigma s\left(1-\frac{s}{\rho^2\sigma}\right).
$$

记 $K=\rho^2\sigma$，分离变量：

$$
\frac{ds}{s(1-s/K)}=2\lambda\sigma\,dt.
$$

利用 $1/[s(1-s/K)]=1/s+1/(K-s)$ 积分：

$$
\ln\left|\frac{s}{K-s}\right|=2\lambda\sigma t+C.
$$

结合初值，对于 $r(0)>0$ 得到：

$$
\boxed{
r^2(t)=\frac{\rho^2\sigma}{1+\left(\frac{\rho^2\sigma}{r^2(0)}-1\right)e^{-2\lambda\sigma t}}
}.
$$

当初值就在目标圆上时，恒定解同样满足该表达式。故 $r(t)\to\rho\sqrt\sigma$。

### 4.2 恢复关节周期输出

由 $\dot\theta=\omega$：

$$
\theta(t)=\omega t+\theta_0.
$$

取 $q=b+u$，稳态为：

$$
\boxed{q(t)=b+\rho\sqrt\sigma\cos(\omega t+\theta_0)}.
$$

稳态幅值是 $\rho\sqrt\sigma$，仅当 $\sigma=1$ 时等于 $\rho$。

精确初始化为 $u=v=0$ 会一直停在原点，必须使用非零初值。单振荡器恢复的是周期轨道；受到扰动后公共相位可能改变，不保证回到原先同一时刻的相位。

## 5. 归一化：分离内部节律与实际摆幅

令 $A=\rho\sqrt\sigma$，并定义新的归一化状态：

$$
\mathbf z=\frac1A\begin{bmatrix}u\\v\end{bmatrix},\qquad\alpha=\lambda\sigma.
$$

参数恒定时：

$$
\boxed{\dot{\mathbf z}=\alpha(1-\|\mathbf z\|^2)\mathbf z+\omega J\mathbf z}.
$$

稳定半径现在是 1。第 $i$ 个关节可用：

$$
\mathbf z_i=\begin{bmatrix}x_i\\y_i\end{bmatrix},\qquad q_i=b_i+A_i x_i.
$$

这样 $A_i=0$ 只关闭关节的输出摆幅，不会使内部振荡器出现除零。若动态改变幅值，建议将此视为独立的输出调制设计；不能把时变归一化直接当成恒定参数变换，忽略其导数项。

## 6. 构造具有目标相位差的耦合网络

目标：第 $i$ 个振荡器相对于公共相位具有偏移 $\delta_i$。定义旋转矩阵：

$$
R(\phi)=\begin{bmatrix}\cos\phi&-\sin\phi\\\sin\phi&\cos\phi\end{bmatrix}.
$$

使用以下网络：

$$
\boxed{
\dot{\mathbf z}_i=
\alpha(1-\|\mathbf z_i\|^2)\mathbf z_i+\omega J\mathbf z_i
+\kappa\sum_jw_{ij}\left[R(\delta_i-\delta_j)\mathbf z_j-\mathbf z_i\right]
}.
$$

$w_{ij}\ge0$ 表示连接权重，$\kappa>0$ 表示耦合强度。旋转邻居状态后再求差，就是在比较“邻居换算到我的目标相位后，是否与我一致”。

若：

$$
\mathbf z_i=
\begin{bmatrix}\cos(\omega t+\delta_i+\theta_0)\\\sin(\omega t+\delta_i+\theta_0)\end{bmatrix},
$$

则 $R(\delta_i-\delta_j)\mathbf z_j=\mathbf z_i$，所有耦合误差为零。因此目标相位关系是系统的一组解。

**目标解存在，不等于已经证明它稳定。** 下一节分析局部恢复性质。

## 7. 目标相位同步的局部稳定性推导

假设：所有振荡器具有相同的恒定 $\alpha>0$ 和 $\omega$；$\delta_i$ 恒定；连接图无向、权重非负且连通。

为避免与权重 $w_{ij}$ 混淆，用 $\mathbf a_i$ 表示去除目标相位后的状态：

$$
\mathbf a_i=R(-\delta_i)\mathbf z_i.
$$

旋转保持长度，且与 $J$ 可交换，于是：

$$
\dot{\mathbf a}_i=
\alpha(1-\|\mathbf a_i\|^2)\mathbf a_i+\omega J\mathbf a_i
+\kappa\sum_jw_{ij}(\mathbf a_j-\mathbf a_i).
$$

再进入旋转坐标系：

$$
\mathbf h_i=R(-\omega t)\mathbf a_i.
$$

求导后旋转项抵消：

$$
\dot{\mathbf h}_i=
\alpha(1-\|\mathbf h_i\|^2)\mathbf h_i
+\kappa\sum_jw_{ij}(\mathbf h_j-\mathbf h_i).
$$

目标成为所有 $\mathbf h_i=\mathbf h^*$，且 $\|\mathbf h^*\|=1$。

定义拉普拉斯矩阵：

$$
L=D-W,\qquad D_{ii}=\sum_jw_{ij}.
$$

连通无向图的特征值满足：

$$
0=\ell_1<\ell_2\le\cdots\le\ell_N.
$$

对径向项 $f(\mathbf h)=\alpha(1-\mathbf h^T\mathbf h)\mathbf h$ 求导：

$$
Df(\mathbf h)=\alpha(1-\|\mathbf h\|^2)I-2\alpha\mathbf h\mathbf h^T.
$$

在同步单位状态处：

$$
Df(\mathbf h^*)=-2\alpha\mathbf h^*\mathbf h^{*T}.
$$

整体线性化为：

$$
\dot\eta=\left[I_N\otimes(-2\alpha\mathbf h^*\mathbf h^{*T})-\kappa L\otimes I_2\right]\eta.
$$

将扰动按图特征向量以及径向、切向分解，对每个图模态 $k$：

$$
\boxed{\dot\eta_{r,k}=-(2\alpha+\kappa\ell_k)\eta_{r,k}},
$$

$$
\boxed{\dot\eta_{\theta,k}=-\kappa\ell_k\eta_{\theta,k}}.
$$

结论：所有径向扰动衰减；$k\ge2$ 的相对相位扰动衰减；$k=1$ 的公共切向模态为零，表示整个网络共同改变相位。

所以，在上述假设下，同步周期轨道附近具有幅值与相对相位恢复性质，公共相位自由。该结论是局部结论，不是任意初值的全局收敛证明。异频、时变相位、非对称连接或参数不同的网络需要另行分析。

## 8. 从相位差形成蛇身行波

对 $M$ 个水平关节或模块，令：

$$
\delta_m=-m\Delta,\qquad m=0,1,\ldots,M-1.
$$

则稳态：

$$
\boxed{q_m(t)=b+A\cos(\omega t-m\Delta+\theta_0)}.
$$

沿同一波相位有 $\omega t-m\Delta=\text{常数}$，所以：

$$
\omega-\Delta\frac{dm}{dt}=0
\quad\Rightarrow\quad
\boxed{\frac{dm}{dt}=\frac\omega\Delta}.
$$

这是以模块/秒表示的波相位传播速度，需 $\Delta\ne0$；离散采样还存在相位混叠。它不是机器人在地面上的行进速度。

### 四模块示例

仅为理解波形，设 $\Delta=\pi/2,A=20^\circ,b=0,\theta_0=0$，$T=2\pi/|\omega|$，取 $\omega>0$：

| 时刻 | 模块1 | 模块2 | 模块3 | 模块4 |
|---|---:|---:|---:|---:|
| $0$ | $20^\circ$ | $0$ | $-20^\circ$ | $0$ |
| $T/4$ | $0$ | $20^\circ$ | $0$ | $-20^\circ$ |
| $T/2$ | $-20^\circ$ | $0$ | $20^\circ$ | $0$ |
| $3T/4$ | $0$ | $-20^\circ$ | $0$ | $20^\circ$ |

对于偏航/俯仰正交模块：

$$
q_{y,m}=b_y+A_y\cos(\omega t-m\Delta),
$$

$$
q_{p,m}=b_p+A_p\cos(\omega t-m\Delta+\psi).
$$

$A_p=0$ 表示俯仰不摆动；$A_p>0$ 加入竖直弯曲；$\psi$ 决定两组动作的相对时序。这只规定关节节律，具体步态和推进效果还取决于接触条件。

## 9. 从连杆朝向波推导关节角波幅

考虑平面链条，设连杆绝对朝向：

$$
\beta_m=a\sin(\omega t-m\Delta).
$$

按选定正方向，关节角是相邻连杆朝向差：

$$
q_m=\beta_m-\beta_{m-1}.
$$

令 $\xi=\omega t-m\Delta$：

$$
\begin{aligned}
q_m&=a\sin\xi-a\sin(\xi+\Delta)\\
&=-2a\sin(\Delta/2)\cos(\xi+\Delta/2).
\end{aligned}
$$

所以幅值：

$$
\boxed{A_q=2|a\sin(\Delta/2)|}.
$$

若 $\Delta=2\pi k_n/n$，则：

$$
\boxed{A_q=2\left|a\sin\left(\frac{k_n\pi}{n}\right)\right|}.
$$

这解释了 SnakeSys 的 `rhoCalFun()` 中 `2 * ay * sin(kn * pi / n)` 的结构。代码保留表达式符号；把它解释为物理幅值时需考虑绝对值和相位吸收，并保证模型参数合法。

连杆朝向波的幅值不是关节角波的幅值。此处是平面同轴弯曲推导，不是任意三维蛇身的完整几何证明。

## 10. 对应 SnakeSys 源码

项目根目录：`/home/amoy/F407_active/SnakeSys`。核心文件：

`ros2/src/snake/snake_cpg/src/snake_cpg_hopf_node.cpp`

| 函数/变量 | 对应数学内容 |
|---|---|
| `hopfOscillator()`，约第102行 | 单振荡器与耦合微分方程 |
| `adjacencyFun()`、`weightFun()` | 网络连接与权重 |
| `laplaceFun()`，约第365行 | 拉普拉斯矩阵 |
| `phiFun()`、`transFun()` | 相位与幅值坐标变换 |
| `rhoCalFun()`，约第449行 | 从步态参数计算幅值参数 |
| `calParams()`，约第708行 | 组装整个网络 |
| `cbFeedback()`，约第850行 | 积分、提取关节角并发布 |

整体可概括为：

$$
\dot{\mathbf s}=(\Omega+\Gamma-K_cG)(\mathbf s-\mathbf c),
$$

$$
G=D^{-1}(L\otimes I_2)D.
$$

$\Omega$ 为旋转项，$\Gamma$ 为非线性径向恢复项，$K_c$ 为耦合增益矩阵，$D$ 包含幅值缩放与相位旋转，$\mathbf c$ 为振荡中心。先在统一坐标中同步，再变换回目标幅值和相位。

`mat_ematrix_` 提取各振荡器的第一个状态作为关节角。源码中的完整参数化网络比第7节的同参数模型更一般，因此不能不核对假设就直接套用该局部稳定性证明。

### 改进径向恢复项

当前源码令：

$$
e=\sigma-\frac{u^2+v^2}{\rho^2},
$$

$$
\xi_\gamma=
\begin{cases}
\lambda\sigma\tanh(k_ge/2),&\sigma>0,\ e<0,\\
\lambda e,&\text{其他}.
\end{cases}
$$

这里 $u,v$ 指减去振荡中心后的状态。正参数下，振幅过大时仍向内恢复，但恢复系数有界，不能再使用原始模型的 Logistic 精确解。

### 单位与边界

- 源码内部角度用度，发布时转成弧度；自己的算法最好统一采用弧度。
- `omegaCalFun()` 将输入参数乘 $\pi$，不能直接把 `cpg_omega` 当作 Hz；若参数为 $p$，则 $\omega=p\pi$，对应带符号频率 $p/2$。
- 相位参数也存在乘 $\pi$ 的换算，移植时需要统一。
- 原模型含 $1/\rho$ 和 $1/\rho^2$，不能直接设 $\rho=0$ 来关闭某组关节。
- 本文基础推导的偏置恒定。运行中改变偏置和参数，需要考虑额外的瞬态过程。
- 当前代码的舵机位置反馈主要用于初始化，时间戳用于积分间隔；未发现用负载、电流、相机或 IMU 自动调整 CPG 的完整环境反馈控制律。

## 11. 数值积分与控制周期

拼接状态：

$$
Z=[x_1,y_1,\ldots,x_N,y_N]^T,\qquad\dot Z=F(Z,p).
$$

四阶 Runge–Kutta：

$$
\begin{aligned}
k_1&=F(Z_k,p),\\
k_2&=F(Z_k+\tfrac h2k_1,p),\\
k_3&=F(Z_k+\tfrac h2k_2,p),\\
k_4&=F(Z_k+hk_3,p),\\
Z_{k+1}&=Z_k+\frac h6(k_1+2k_2+2k_3+k_4).
\end{aligned}
$$

上式在一步内将参数视为固定；若参数也用微分方程演化，可一起纳入积分状态。每个阶段必须从同一组阶段状态计算全体导数，不可边计算边覆盖邻居状态。

SnakeSys 当前使用 GSL 的 `rk8pd` 积分器；RK4 是便于独立实现与学习的另一种选择，不是对源码积分器的描述。连续系统稳定不自动保证任意步长下数值稳定，需用减小步长的结果对照波形和相位误差。

控制流程：

```text
非零状态初始化
→ 读取/平滑步态参数
→ 计算自身项与耦合项
→ 数值积分
→ 关节零位与方向映射
→ 角度和速度限制
→ 同步发送目标
```

## 12. 参数变化、停止和执行器约束

幅值平滑：

$$
\tau_A\dot A_i=A_{i,\mathrm{cmd}}-A_i,\qquad\tau_A>0.
$$

偏置和频率也可以平滑变化。频率变化时：

$$
\theta(t)=\theta(0)+\int_0^t\omega(\tau)\,d\tau.
$$

不能直接用当前频率乘绝对时间，否则切换频率可能跳相位。改变耦合目标相位还会引入网络瞬态。

关节映射可写为：

$$
q_i=q_{0,i}+s_i(b_i+A_ix_i),\qquad s_i\in\{-1,+1\}.
$$

$q_{0,i}$ 为机械零位，$s_i$ 为安装方向。需与实机舵机 ID、关节顺序和机械限位对应。

固定参数的稳态正弦满足：

$$
|\dot q|_{\max}=A|\omega|,\qquad
|\ddot q|_{\max}=A\omega^2.
$$

频率翻倍，最大速度翻倍，最大加速度变为四倍。时变幅值、偏置以及启动瞬态下，还需计入它们的导数贡献；不能只用稳态公式验限。

“保持姿态”“摆幅渐降”“关闭扭矩”是不同的停止行为。硬限幅会改变输出波形，也不等于解决了跟踪和接触问题。

## 13. 结合当前机器人理解实现规模

按当前 `joho_snake_robot` 固件配置：4 个正交双轴模块、8 只舵机。每个关节一个二维 Hopf 振荡器，对应16个内部状态。

上层算法当前另有20关节配置，SPI硬件接口为8路；接实机前应统一数量与映射，不能直接把20路算法结果送进8路协议。

若先做平面行波，可以令俯仰输出幅值为零，先验证水平关节的幅值、频率和相位关系。先验算波形，再验证关节跟踪，最后观察地面位移。

## 14. 自检问题

1. 为什么一个关节需要两个内部状态？因为二维旋转状态在单轴的投影产生周期角度。
2. 稳态幅值是多少？原模型为 $\rho\sqrt\sigma$。
3. 为什么不能全零初始化？原点仍是精确平衡点，不会自行离开。
4. 耦合项为什么有旋转矩阵？要把邻居变换到自己的目标相位后再比较。
5. 什么稳定性已经证明？指定假设下同步轨道附近的幅值及相对相位恢复。
6. 什么尚未证明？任意初值全局同步、任意参数切换稳定，以及机器人实际推进和路径跟踪稳定。
7. 是否必须有SLAM才能运行CPG？不需要；SLAM可为后续整体运动反馈提供位置与方向。

## 参考

- 本地源码：`SnakeSys/ros2/src/snake/snake_cpg/src/snake_cpg_hopf_node.cpp`。
- [SnakeSys 项目](https://github.com/LiuXPs/SnakeSys)
- [Bio-Inspired Multimodal Motion Gait Control of Snake Robots with Environmental Adaptability Based on ROS](https://www.mdpi.com/2079-9292/13/17/3437)

本文公式按当前源码和上述明确假设整理。归一化网络及其局部稳定性证明用于教学，不代表项目每一种模式和参数组合都已经获得相同证明。
