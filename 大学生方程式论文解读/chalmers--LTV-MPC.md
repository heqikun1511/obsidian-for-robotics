---
tags:
  - 控制理论
  - MPC
  - 线性化
  - 状态空间
created: 2026-07-13
---

[[MPC]]

![[Pasted image 20261128114927.png]]

## 1. 单轨模型（Single-Track Model）

- **长什么样**：也就是常说的**“自行车模型”**。它假设车辆左右两侧完全对称，把前轴的两个车轮合并成一个前轮，把后轴的两个车轮合并成一个后轮。因此，车就像一辆两轮自行车。
- **优点**：计算量极小，没有复杂的左右轮分配问题。文中也提到，这是“最简单的模型，所需计算资源也最少，对实时性非常有利”。
- **缺点**：精度有限（正如文中说的“最大的缺陷在于其精度不足”）。因为它忽略了左右车轮的载荷转移（转弯时外侧车轮受力大、内侧受力小），也忽略了左右轮转角可能不同（阿克曼转向）。
- **适用场景**：普通驾驶工况、中低速、或者横向加速度不大（文中提到的 0.5G 以下）的情况。

## 2. 双轨模型（Double-Track Model / Two-Track Model）

- **长什么样**：**还原了车辆真实的四个轮子**（也就是左前、右前、左后、右后）。它不再把左右合并。
- **优点**：精度极高。文中提到它“会同时考虑四个轮子以及车辆的滚动运动”。在双车道变换测试中，“带有轮胎力滞后模型的单轨道模型与双轨道模型性能相当”——但这需要加非常复杂的补偿，而双轨模型天生就能反映车辆横摆（甩尾）、侧倾以及四个轮子不同的侧偏力。
- **缺点**：极其复杂。计算量是单轨的好几倍，需要处理四个车轮的滑移率、侧偏角等参数，调试起来非常困难。
- **适用场景**：极限工况、高动态应用（如文中提到的**赛车控制**）、或者需要极其精细的车辆稳定性控制（如 ESP、直接横摆力矩控制）。

# 3.1 模型预测控制 (Model Predictive Control, MPC) 学习笔记

> **💡 核心总结**：本节介绍了 MPC 的基本框架、数学表达、成本函数设计以及“滚动优化”机制。文末指出了 MPC 算力消耗大的缺点，并引出了**线性化 MPC** 作为折中方案（这正是 LTV-MPC 的基础）。公式 (3.2) 的成本函数与 LQR 完全同源。

---

## 1. MPC 的核心优势与应用场景

- **适用场景**：非常适合需要考虑**安全要求**的系统（例如车辆控制中的车道保持）。
- **三大核心优势**：
  1. **处理约束 (Constraint handling)**：这是 MPC 区别于 LQR 等无约束算法的核心特征。
  2. **模型与参数的明确定义**：可以显式地将如“车轮转角限制”、“道路边界限制”等物理边界纳入考虑。
  3. **预测未来 (Predictive)**：能够基于动态模型预测未来的系统行为，并提前做出反应。

## 2. MPC 的基本原理与数学表达

MPC 基于动态系统的**有限时域优化 (Finite-horizon optimization)**。在时刻 $t$，控制器采样当前状态，并在未来时间段 $T$ 内划分 $N$ 个步长进行优化。

**基本数学公式 (式 3.1)：**

$$
\begin{aligned}
\min_{u} \quad & J(x_k, u_k) \\
\text{subject to} \quad & x_{k+1} = f(x_k, u_k) \\
& x_k \in \mathbb{X} \quad (\text{状态约束}) \\
& u_k \in \mathbb{U} \quad (\text{控制输入约束})
\end{aligned}
$$

- $x$：系统状态 (System states)
- $u$：控制输入 (Control inputs)
- $f(x_k, u_k)$：系统动力学模型
- $\mathbb{X}, \mathbb{U}$：状态和控制输入的约束集

> [!warning] 时域参数 ($N, T$) 的权衡
> - 总时长 $T$ 长，步数 $N$ 少 $\rightarrow$ 对系统演化的近似精度差。
> - 总时长 $T$ 短，步数 $N$ 多 $\rightarrow$ 视野太短 (Look far enough)，可能无法使系统达到稳定状态。

## 3. 成本函数 (Cost Function) 设计

成本函数 $J$ 决定了控制器的目标，通常采用**二次型成本函数 (Quadratic Cost)**，如**式 (3.2)** 所示：

$$
J(x_k, u_k) = x_N^T Q x_N + \sum_{k=1}^{N-1} (x_k^T Q x_k + u_k^T R u_k)
$$

- **$Q$ 矩阵（半正定）**：惩罚状态误差（希望系统更贴合目标轨迹）。
- **$R$ 矩阵（正定）**：惩罚控制输入（希望控制动作更平缓，节省能量）。
- **调参逻辑**：通过调整 $Q$ 和 $R$ 的权重，决定系统更看重“状态准确”还是“输入省力”。

## 4. 滚动优化机制 (Receding Horizon)

1. 求解优化问题 (3.1)，得到最优控制序列 $u_k^*$。
2. **只将第一个控制量**（即当前时刻的控制指令）应用于实际系统 (Plant)。
3. 在下一个时间步，重新采样当前状态，重复上述过程。

# 3.2 控制器模型的逐次线性化 (Successive linearization of controller model)

> **💡 核心总结**：非线性车辆模型无法直接用于二次规划 (QP) 求解器。本节介绍了如何在 MPC 的每一步优化中，利用**雅可比矩阵 (Jacobian)** 在当前状态点对非线性模型进行局部线性化，从而得到线性时变 (LTV) 模型，供 QP 求解器使用。

---

## 1. 为什么需要逐次线性化？

- **问题**：车辆模型是非线性的 (Nonlinear)，而二次规划 (QP) 求解器只能处理**线性**约束和**二次**目标函数。
- **解决方案**：在每个时间步 (At every update step)，当获取到新状态时，围绕当前状态对模型进行线性化。随着状态更新而不断重新线性化的过程，被称为**逐次线性化 (Successive linearization)**。

## 2. 非线性系统描述

系统的状态演化方程和输出方程可以概括为：

$$
\dot{\mathbf{x}} = F(\mathbf{x}, \mathbf{u}) \tag{3.3}
$$

$$
\mathbf{y} = Z(\mathbf{x}, \mathbf{u}) \tag{3.4}
$$

- $F$ 和 $Z$ 是状态 $\mathbf{x}$ 和输入 $\mathbf{u}$ 的任意非线性函数。

## 3. 如何实现线性化？(雅可比矩阵)

围绕当前状态和输入，通过计算**雅可比矩阵 (Jacobian matrices)** 并将当前值代入，即可实现线性化。

**状态方程矩阵 $A_L$：**

$$
A_L = \begin{bmatrix}
\frac{\partial f_1}{\partial x_1} & \frac{\partial f_1}{\partial x_2} & \dots & \frac{\partial f_1}{\partial x_n} \\
\frac{\partial f_2}{\partial x_1} & \frac{\partial f_2}{\partial x_2} & \dots & \frac{\partial f_2}{\partial x_n} \\
\vdots & \vdots & \ddots & \vdots \\
\frac{\partial f_n}{\partial x_1} & \frac{\partial f_n}{\partial x_2} & \dots & \frac{\partial f_n}{\partial x_n}
\end{bmatrix} \tag{3.5}
$$

简写形式（$i$ 为非线性函数索引，$j$ 为状态或控制输入索引）：

$$
A_L(i, j) = \frac{\partial f_i}{\partial x_j} \tag{3.6}
$$

同理，可以求得控制输入矩阵 $B_L$、输出状态矩阵 $C_L$ 和直接传递矩阵 $D_L$：

- $B_L(i, j) = \frac{\partial f_i}{\partial u_j}$
- $C_L(i, j) = \frac{\partial z_i}{\partial x_j}$
- $D_L(i, j) = \frac{\partial z_i}{\partial u_j}$

## 4. 线性化后的系统方程 (偏差形式)

定义相对于所选线性化点 $\mathbf{x}_0$ 和 $\mathbf{u}_0$ 的状态与输入偏差：

$$
\delta\dot{\mathbf{x}} = A_L \delta\mathbf{x} + B_L \delta\mathbf{u} \tag{3.7}
$$

其中：

- $\delta\dot{\mathbf{x}} = \dot{\mathbf{x}}_L - \dot{\mathbf{x}}_0$
- $\delta\mathbf{x} = \mathbf{x}_L - \mathbf{x}_0$
- $\delta\mathbf{u} = \mathbf{u}_L - \mathbf{u}_0$

**重写方程 (3.7)**，得到最终的绝对形式方程：

$$
\dot{\mathbf{x}} = \dot{\mathbf{x}}_0 + A_L(\mathbf{x}_L - \mathbf{x}_0) + B_L(\mathbf{u}_L - \mathbf{u}_0) \tag{3.8}
$$

# 3.2 控制器模型的逐次线性化 (补充：仿射形式)

> **💡 核心总结**：本节将上一部分的“偏差形式”线性方程，通过代数变形，整理成了标准的**仿射状态空间形式（Affine State-Space Form）**。这是为了直接将其喂给底层优化器（如 QP 求解器）进行求解。

---

## 1. 变量定义回顾

- $\mathbf{x}_L$ 和 $\mathbf{u}_L$：我们要优化的**未来状态**和**未来输入**变量。
- $\mathbf{x}_0$ 和 $\mathbf{u}_0$：当前采样得到的**实测状态**和**当前输入**（在优化问题中，它们是**已知常数**）。
- $A_L, B_L, C_L, D_L$：在 $(\mathbf{x}_0, \mathbf{u}_0)$ 处实时计算的雅可比矩阵。

## 2. 从偏差形式到绝对形式

由上一节的公式 (3.7) 和 (3.8)：

$$
\dot{\mathbf{x}} = \dot{\mathbf{x}}_0 + A_L(\mathbf{x}_L - \mathbf{x}_0) + B_L(\mathbf{u}_L - \mathbf{u}_0)
$$

**关键步骤：** 将公式中的常数项提取出来并合并。

展开公式：

$$
\dot{\mathbf{x}} = A_L\mathbf{x}_L + B_L\mathbf{u}_L + (\dot{\mathbf{x}}_0 - A_L\mathbf{x}_0 - B_L\mathbf{u}_0)
$$

## 3. 引入常数项 $K$ 后的标准形式 (式 3.9 - 3.11)

定义常数项 $K$：

$$
K = \dot{\mathbf{x}}_0 - A_L\mathbf{x}_0 - B_L\mathbf{u}_0 \tag{3.11}
$$

重写状态演化方程和输出方程，得到最终的**仿射状态空间模型**：

$$
\dot{\mathbf{x}}_L = A_L\mathbf{x}_L + B_L\mathbf{u}_L + K \tag{3.9}
$$

$$
\mathbf{y}_L = C_L\mathbf{x}_L + D_L\mathbf{u}_L \tag{3.10}
$$

> [!important] 为什么要把 $K$ 提出来？
> - **优化器友好**：由于 $\mathbf{x}_0, \mathbf{u}_0, \dot{\mathbf{x}}_0$ 在当前采样时刻是**已知数值**，因此 $K$ 是一个纯数字的常数向量。
> - 把方程写成 $\dot{\mathbf{x}}_L = A_L\mathbf{x}_L + B_L\mathbf{u}_L + K$，这在数学上被称为**仿射系统 (Affine System)**。相比于乘满变量的原始方程，优化器（如 OSQP、qpOASES）更喜欢这种“线性部分 + 常数偏置”的格式。

---

> [!warning] 小贴士
> 如果在推导或代码实现中，选择了偏差量 $\delta\mathbf{x}, \delta\mathbf{u}$ 作为优化变量，那么常数项 $K$ 就消失了（因为偏移了）；但在很多实际自动驾驶代码中，为了方便设置物理约束（如直接把速度、转角限制在绝对范围内），更常采用 (3.9) 和 (3.10) 这种绝对变量的仿射形式。

# 3.2.1 离散化 (Discretization)

> **💡 核心总结**：MPC 的优化求解器（计算机代码）只能处理离散时间步的数据。本节通过严格的数学推导（积分因子法），将上一节的**连续仿射状态空间方程**，转换成了计算机能直接使用的**离散时间状态空间方程**。

---

## 1. 推导起点与目标

起点：连续时间的仿射方程 (3.9)

$$
\dot{\mathbf{x}}(t) = A_L\mathbf{x}(t) + B_L\mathbf{u}(t) + K
$$

目标：求得经过采样时间 $T_s$ 后，下一时刻状态 $\mathbf{x}[k+1]$ 与当前状态 $\mathbf{x}[k]$、输入 $\mathbf{u}[k]$ 的关系。

## 2. 求解连续微分方程（构造积分因子）

这是一个典型的一阶线性非齐次微分方程。推导核心是两边同乘**积分因子** $e^{-A_L t}$。

1. 两边同乘 $e^{-A_L t}$，得到式 (3.12)：

$$
e^{-A_L t}\dot{\mathbf{x}}(t) = e^{-A_L t}\mathbf{x}(t) + e^{-A_L t}(B_L\mathbf{u}_L + K)
$$

2. 利用矩阵求导法则，将左边合并为乘积的导数，得到式 (3.13)：

$$
\frac{d}{dt}(e^{-A_L t}\mathbf{x}(t)) = e^{-A_L t}(B_L\mathbf{u}_L + K)
$$

3. 两边在 $[0, t]$ 区间内积分，并在两边同乘 $e^{A_L t}$，解出 $\mathbf{x}(t)$ 的通解式 (3.14)：

$$
\mathbf{x}(t) = e^{A_L t}\mathbf{x}(0) + \int_0^t e^{A_L(t-\tau)}(B_L\mathbf{u}_L + K)d\tau
$$

## 3. 引入采样时间与零阶保持器 (ZOH)

- 设采样时间为 $T_s$，令 $t = kT_s$。
- 求下一时刻 $t = (k+1)T_s$ 的状态，代入上式得到式 (3.15)。
- **关键假设（零阶保持器）**：假设在一个采样周期内，控制输入保持不变，即 $\mathbf{u}_L(\tau) = \mathbf{u}_L[k]$。这让我们可以把输入项提到积分号外面。

## 4. 化简积分项

对式 (3.15) 的积分项进行求解（假设 $A_L$ 可逆）：

$$
\int_{kT_s}^{(k+1)T_s} e^{A_L((k+1)T_s-\tau)} d\tau = A_L^{-1}(e^{A_L T_s} - I)
$$

代入并整理，得到离散化后的绝对形式，即式 (3.16)：

$$
\mathbf{x}_L[k+1] = e^{A_L T_s}\mathbf{x}_L[k] + A_L^{-1}(e^{A_L T_s} - I)(B_L\mathbf{u}_L[k] + K)
$$

## 5. 最终的离散状态空间模型 (式 3.17 - 3.18)

为了方便代码编程和后续 QP 求解，定义离散化矩阵：

- **系统矩阵**：$A_d = e^{A_L T_s}$
- **输入矩阵**：$B_d = A_L^{-1}(e^{A_L T_s} - I)B_L$
- **常数项**：$\mathbb{K} = A_L^{-1}(e^{A_L T_s} - I)K$
- **输出矩阵**：$C_d = C_L, \quad D_d = D_L$

得到最终的**离散化状态更新方程和输出方程**：

$$
\mathbf{x}_L[k+1] = A_d\mathbf{x}_L[k] + B_d\mathbf{u}_L[k] + \mathbb{K} \tag{3.17}
$$

$$
\mathbf{y}_L[k+1] = C_d\mathbf{x}_L[k] + D_d\mathbf{u}_L[k] \tag{3.18}
$$

> [!note] 为什么要注意“可逆”这个条件？
> 在推导 $B_d$ 和 $\mathbb{K}$ 时，用到了 $A_L^{-1}$。这要求线性化后的系统矩阵 $A_L$ 必须是非奇异的（行列式不为0）。如果遇到奇异矩阵，通常需要通过泰勒级数展开 $e^{A_L T_s}$ 来直接计算 $B_d$，避免求逆。
> 为什么需要积分因子？
> 积分因子的作用：把“两坨”合并成“一坨”
> 高等数学里教过我们，对于一阶线性微分方程，有一个通用的解法：**两边同乘一个特定的函数（积分因子）**。
> 在这个系统里，这个神奇的因子就是 $e^{-A_L t}$。

# 3.3 二次规划建模 (Quadratic programming formulation)
> **💡 核心总结**：为了能让计算机“快速”求解线性 MPC 问题，我们通常将优化问题转换为**二次规划 (QP)** 的标准形式。QP 求解器（如 OSQP、qpOASES）只认识这种特定的数学结构，只要把变量、矩阵和约束塞进去，它就能瞬间算出最优解。
---
## 1. 通用 QP 标准形式
标准的二次规划问题（式 3.19）形式如下：
$$
\min_{u} J = \frac{1}{2} u^T H u + f^T u
$$
$$
\text{subject to} \quad D_{in} u \leq b_{in}
$$
$$
D_{eq} u = b_{eq}
$$
$$
lb \leq u \leq ub
$$
## 2. 各参数含义详解
- **$u$**：**优化变量（决策变量）**。在 MPC 中，$u$ 代表我们要优化的未来的控制输入序列（如 [方向盘转角1, 方向盘转角2, ...]）。
- **$H$**：**Hessian 矩阵**（必须是**半正定**或**正定**矩阵）。对应 MPC 的成本函数中的二次项（比如 $u^T R u$）。它决定了目标函数是一个“碗”状的凸曲面，保证有唯一极小值。
- **$f$**：**线性项系数向量**。如果 MPC 的成本函数里有线性项（比如展开交叉项后产生的，或者直接惩罚输入的绝对值），就会进入这里。
- **$D_{in} u \leq b_{in}$**：**不等式约束**。例如，要求预测轨迹偏离参考线的距离不能超过 0.5 米。
- **$D_{eq} u = b_{eq}$**：**等式约束**。例如，物理动力学方程 $x_{k+1} = A x_k + B u_k$ 必须严格满足。
- **$lb \leq u \leq ub$**：**边界约束**。给控制输入 $u$ 加上硬性上下限，例如方向盘转角最大打 450 度。
## 3. MPC 是怎么变成 QP 的？
在步骤 3.2 中，我们得到了离散的线性模型：

$$
x_{k+1} = A_d x_k + B_d u_k + \mathbb{K}
$$

我们在 MPC 中要优化未来 $N$ 步，成本函数（也就是我们要最小化的目标）是：

$$
J = \sum_{k=1}^N (x_k^T Q x_k + u_k^T R u_k)
$$

**转换操作**：
1. 利用离散模型 $x_{k+1} = A_d x_k + B_d u_k + \mathbb{K}$，把未来所有时刻的状态 $x_1, x_2, ..., x_N$ 全部用当前状态 $x_0$ 和未来的控制输入 $u_0, u_1, ..., u_{N-1}$ 表示。
2. 这个代入过程会消掉状态变量 $x$，使得整个成本函数和约束条件里只剩下唯一的未知数——输入序列 $U$。
3. 将所有输入序列 $U$ 拉直成一个长向量。
4. 把刚才展开的二次型合并同类项，得到 $U^T H U + f^T U$ 的形式。约束也提取成 $D_{in} U \leq b_{in}$ 等格式。
> [!info] QP 求解器的“魔力”
> 传统方法可能得用迭代算法去一点点试探，而 QP 求解器利用了凸优化的数学性质，能像“直接挖到碗底”一样，只用几毫秒就能算出这个二次型问题的全局最优解。

**💡 小贴士：QP 求解器为什么能“一秒算到底”？**

下面从“无约束 → 有约束 → 工程加速”三个阶段，解释 QP 求解器如何在几毫秒内“直接挖到碗底”。

**第一阶段：没有约束时，怎么一秒算到底？**

假设我们的问题是最小化：

$$
J = \frac{1}{2} U^T H U + f^T U
$$

（这里 $U$ 是我们要找的控制输入序列向量，$H$ 是一个正定矩阵，代表那个“碗”的曲率。）

- **求导找极值**：在微积分中，要找极小值，就令导数等于零。目标函数对 $U$ 求一阶导数（梯度）：

$$
\nabla J = H U + f = 0
$$

- **解线性方程组**：这就变成了一个最简单的线性方程组 $HU = -f$。因为 $H$ 是正定的（碗开口向上），直接两边乘上 $H$ 的逆矩阵：

$$
U^* = -H^{-1} f
$$

> 结论：如果没有约束，QP 根本不需要“迭代搜索”，只需要做一次矩阵求逆（或矩阵分解）和一次矩阵乘法。计算机做这种密集的线性代数运算极快，这就是“一步到位”。

**第二阶段：有约束时（MPC 的常态），怎么快速绕开墙？**

现实中，MPC 不能随便输出无穷大的控制量，必须满足 $A_{eq}U = b_{eq}$（等式约束，如物理方程）和 $D_{in}U \leq b_{in}$（不等式约束，如方向盘不能打死）。有了“墙”（约束），最优解就不能随便落在碗底了，它可能被卡在“墙上”。此时上面的求导法就失效了。求解器主要有两套“武器”：

- **武器一：有效集法（Active Set Method）——“试错与解方程”**
  - **猜（迭代）**：求解器先猜一个起点，假设某些不等式约束是“碰壁”的（有效约束），其他的当作不存在。
  - **解（无约束转化）**：把那些假设“碰壁”的约束当成等式代入，这不就又变成第一阶段的“解线性方程组”了吗？直接算出一个解。
  - **验（检查）**：算出来的解，如果刚好满足那些被忽略的约束、且碰壁的约束也没有越界，那就是最优解！如果不满足，就更新“有效集”（改变哪些约束被当作碰壁），重新解一次。
  - **为什么快**：因为 MPC 控制是一个连续的过程，上一毫秒的“有效约束”极大概率和这一毫秒是一样的（车一直在贴着车道线开，或方向盘一直处于最大转角）。因此，有效集法通常只需要 1~2 次迭代就能找到答案，每次迭代就是解个线性方程组。

- **武器二：内点法（Interior Point Method）——“化繁为简的平滑”**
  - **加障碍函数**：内点法不想考虑“撞墙”的复杂情况，它想在“碗”的内部（满足所有约束的安全区域）直接滑到最底端。它通过在目标函数里加上一个“屏障”（惩罚函数），一旦靠近边界，惩罚就趋近于无穷大，逼迫解留在内部。
  - **牛顿法极速下降**：加完屏障后，问题变平滑了。内点法利用牛顿法（利用二阶导数信息）求解。牛顿法的特点是：如果起点不太远，它是以平方级的速度收敛的（比如误差：0.1 → 0.01 → 0.0001 → 0.00000001）。
  - **为什么快**：无论问题多大，内点法通常只需要固定的 20~50 次迭代（通常更少）就能达到极高的精度。而且，它每次迭代底层的计算也是高度优化的矩阵分解（比如 $LDL^T$ 分解）。

**第三阶段：工业级加速的黑魔法——稀疏性与代码优化**

数学理论好，不代表代码跑得快。MPC 里的 QP 求解器（如 OSQP）还有一个核心绝招：利用稀疏性。

- **稀疏矩阵运算**：在 MPC 中，我们预测未来 $N$ 步，状态变量和输入变量往往有几百个。$H$ 矩阵其实是一个巨大的矩阵，但 $x_{k+1}$ 只和 $x_k$、$u_k$ 有关，这意味着 $H$ 矩阵里绝大多数元素都是 0。求解器不傻乎乎地去乘那些全是 0 的方块，而是只针对非零元素（对角带附近的带状区域）进行计算。
- **专用求解器**：比如 OSQP 采用了一种叫 ADMM 的算法，把大问题拆成小块，配合极其高效的稀疏矩阵库（如 SuiteSparse），把底层硬件性能压榨到极致。
- **热启动（Warm Start）**：由于 MPC 是不断循环求解的，上一次求解的结果可以直接作为这一次求解的初始值（起点），就像从半山腰开始下山，自然比从山顶开始快得多。

> **总结**：QP 求解器能“直接挖到碗底”，是因为——无约束时直接求导解线性方程组，一步到位；有约束时利用有效集法（把碰壁的墙当等式解）或内点法（用牛顿法在内部极速滑落），将复杂搜索转化为有限的几次线性方程组求解；工程上通过稀疏矩阵技术剔除无用计算，并利用 MPC 循环控制的特点进行热启动，使得哪怕只有几毫秒也能算出全局最优解。

# 3.3 QP问题推导：预测矩阵与代价函数 (Prediction Matrices)
> **💡 核心总结**：MPC 的“预测”过程本质上是一个**矩阵连乘**过程。为了能让 QP 求解器求解，我们需要把“未来 $N$ 步的追踪误差”，用当前状态 $\mathbf{x}_D^k$ 和未来输入 $\mathbf{u}_D^k$ 的矩阵乘积一次性表示出来。这就是图中的 **$P$、$H$、$E$ 三大预测矩阵**的由来。
---
## 1. 单步误差的展开
设系统的输出方程（来自上一节的式 3.18）：

$$
\mathbf{y}_D^{k+i} = C_d \mathbf{x}_D^{k+i} + D_d \mathbf{u}_D^{k+i}
$$

系统需要追踪参考信号 $\mathbf{r}$，因此单步的**追踪误差** $\mathbf{e}$ 为：

$$
\mathbf{e}^{k+i} = \mathbf{y}_D^{k+i} - \mathbf{r}^{k+i}
$$

通过把离散动力学方程 $\mathbf{x}_D^{k+1} = A_d \mathbf{x}_D^k + B_d \mathbf{u}_D^k + \mathbb{K}$ 不断代入，我们可以把未来的状态全部用当前状态和未来输入表示：
- **第 1 步 (式 3.20a)**：$\mathbf{e}^k = C_d \mathbf{x}_D^k + D_d \mathbf{u}_D^k - \mathbf{r}^k$
- **第 2 步 (式 3.20b)**：$\mathbf{e}^{k+1} = C_d (A_d \mathbf{x}_D^k + B_d \mathbf{u}_D^k + \mathbb{K}) + D_d \mathbf{u}_D^{k+1} - \mathbf{r}^{k+1}$
  合并同类项后：$\mathbf{e}^{k+1} = C_d A_d \mathbf{x}_D^k + (C_d B_d \mathbf{u}_D^k + D_d \mathbf{u}_D^{k+1}) + C_d \mathbb{K} - \mathbf{r}^{k+1}$
以此类推，可以展开预测时域内的任意一步误差。

## 2. 写成大矩阵形式 (式 3.21)
为了编程计算方便，我们将预测时域 $n_p$ 内的所有误差、输入、参考信号**拉直成列向量**，并提取出三个关键的矩阵：$P$、$H$、$E$。

### 误差向量矩阵分解

$$
\mathbf{e}_{combined} = P \mathbf{x}_D^k + H \mathbf{u}_{combined} + E \mathbb{K} - \mathbf{r}_{combined}
$$

- **$\mathbf{x}_D^k$**：当前时刻的**已知状态**（常数）。
- **$\mathbf{u}_{combined}$**：我们要优化的**未来控制输入序列**（未知数）。
- **$\mathbb{K}$**：上一步线性化引入的**常数项**。

### 三大矩阵的物理含义
1. **$P$ 矩阵（状态预测矩阵）**：尺寸为 $n_o n_p \times n_x$。
   - 描述了**当前状态**对未来误差的**初始贡献**（自由响应）。
   - 结构呈现乘方递推：$C_d, C_d A_d, C_d A_d^2, \dots, C_d A_d^{n_p-1}$。
2. **$H$ 矩阵（输入预测矩阵）**：尺寸为 $n_o n_p \times n_u n_p$。
   - 描述了**未来控制输入**如何影响未来的误差（受控响应）。
   - 这是一个典型的**下三角 Toeplitz 矩阵**（因为当前时刻的输入无法影响过去，所以右上角全是 0）。
3. **$E$ 矩阵（偏置/常数预测矩阵）**：尺寸为 $n_o n_p \times n_x$。
   - 描述了线性化常数 $\mathbb{K}$ 在每一步预测中累积的稳态偏置。

## 3. 如何将目标函数整理成 QP 标准型？
我们要最小化 MPC 的二次成本函数。这里省略输入惩罚项，只看状态追踪误差：

$$
\min \quad J = \mathbf{e}_{combined}^T \mathbf{Q}_{block} \mathbf{e}_{combined}
$$

将式 (3.21) 代入并展开（把常数项 $\mathbf{x}_D^k, \mathbb{K}, \mathbf{r}$ 合并记为 $\mathbf{f}_{const}$）：

$$
J = (H \mathbf{u}_{combined} + \mathbf{f}_{const})^T \mathbf{Q}_{block} (H \mathbf{u}_{combined} + \mathbf{f}_{const})
$$

$$
J = \mathbf{u}_{combined}^T (H^T \mathbf{Q}_{block} H) \mathbf{u}_{combined} + 2 \mathbf{f}_{const}^T \mathbf{Q}_{block} H \mathbf{u}_{combined} + \text{常数}
$$

对比上节课的 QP 标准型：$J = \frac{1}{2} u^T H_{qp} u + f_{qp}^T u$

我们可以直接提取出 QP 求解器需要的两个核心矩阵：
* **Hessian 矩阵**：$H_{qp} = 2 H^T \mathbf{Q}_{block} H$
* **梯度向量**：$f_{qp} = 2 H^T \mathbf{Q}_{block} \mathbf{f}_{const}$

> [!important] 为什么要费这么大劲推导这些大矩阵？
> 因为一旦推导完毕，MPC 在**每一毫秒**运行时的计算就变得极其简单：
> 1. 采样得到当前状态 $\mathbf{x}_D^k$。
> 2. 代入公式，算出 $f_{qp}$（$H_{qp}$ 只和模型有关，可以离线算好）。
> 3. 把 $H_{qp}$ 和 $f_{qp}$ 喂给 QP 求解器。
> 4. 求解器瞬间返回最优的未来输入序列 $\mathbf{u}_{combined}$。
> 
> 这种“把动态递推转化为静态代数矩阵运算”的工程思想，正是 Model Predictive Control 能落地实用化的关键。

## 1. 单步误差的展开（递推过程）
**前提设定：**
* 当前状态 $\mathbf{x}_D^k$ 和当前输入 $\mathbf{u}_D^k$ 为已知量。
* 输出方程：$\mathbf{y}_D^k = C_d \mathbf{x}_D^k + D_d \mathbf{u}_D^k$
* 追踪误差：$\mathbf{e}^k = \mathbf{y}_D^k - \mathbf{r}^k$
**向前预测第一步 (式 3.20a)：**

$$
\mathbf{e}^k = C_d \mathbf{x}_D^k + D_d \mathbf{u}_D^k - \mathbf{r}^k
$$

**向前预测第二步 (式 3.20b)：**
把 $\mathbf{x}_D^{k+1} = A_d \mathbf{x}_D^k + B_d \mathbf{u}_D^k + \mathbb{K}$ 代入下一步误差中：

$$
\mathbf{e}^{k+1} = C_d (A_d \mathbf{x}_D^k + B_d \mathbf{u}_D^k + \mathbb{K}) + D_d \mathbf{u}_D^{k+1} - \mathbf{r}^{k+1}
$$

展开并合并同类项：

$$
\mathbf{e}^{k+1} = C_d A_d \mathbf{x}_D^k + C_d B_d \mathbf{u}_D^k + D_d \mathbf{u}_D^{k+1} + C_d \mathbb{K} - \mathbf{r}^{k+1}
$$

以此类推，可以将预测时域 $n_p$ 内的所有误差展开。

## 2. 堆叠为大矩阵形式 (式 3.21)
为了进行矩阵运算，我们将预测时域 $n_p$ 内的所有误差、输入、参考信号分别**垂直堆叠成列向量**，提取出三大核心矩阵：

$$
\underbrace{\begin{bmatrix} \mathbf{e}^k \\ \mathbf{e}^{k+1} \\ \mathbf{e}^{k+2} \\ \vdots \\ \mathbf{e}^{k+n_p-1} \end{bmatrix}}_{\mathbf{\bar{e}}_k} =
\underbrace{\begin{bmatrix} C_d \\ C_d A_d \\ C_d A_d^2 \\ \vdots \\ C_d A_d^{n_p-1} \end{bmatrix}}_{P} \mathbf{x}_D^k +
\underbrace{\begin{bmatrix} D_d & 0 & 0 & \dots & 0 \\ C_d B_d & D_d & 0 & \dots & 0 \\ C_d A_d B_d & C_d B_d & D_d & \dots & 0 \\ \vdots & \vdots & \vdots & \ddots & \vdots \\ C_d A_d^{n_p-2} B_d & C_d A_d^{n_p-3} B_d & \dots & \dots & D_d \end{bmatrix}}_{H}
\underbrace{\begin{bmatrix} \mathbf{u}_D^k \\ \mathbf{u}_D^{k+1} \\ \mathbf{u}_D^{k+2} \\ \vdots \\ \mathbf{u}_D^{k+n_p-1} \end{bmatrix}}_{\mathbf{\bar{u}}_k} +
\underbrace{\begin{bmatrix} 0 \\ C_d \mathbb{K} \\ C_d (I+A_d)\mathbb{K} \\ \vdots \\ C_d (I+\sum_{i=1}^{n_p-2} A_d^i)\mathbb{K} \end{bmatrix}}_{E} -
\underbrace{\begin{bmatrix} \mathbf{r}^k \\ \mathbf{r}^{k+1} \\ \mathbf{r}^{k+2} \\ \vdots \\ \mathbf{r}^{k+n_p-1} \end{bmatrix}}_{\mathbf{\bar{r}}_k}
$$

### 三大预测矩阵解析：
1. **$P$ 矩阵（状态预测矩阵）**：描述了**当前状态**对未来误差的**初始贡献**（自由响应）。
2. **$H$ 矩阵（输入预测矩阵）**：描述了**未来控制输入**如何影响未来的误差（受控响应）。注意它是**下三角 Toeplitz 矩阵**（当前输入无法影响过去的误差）。
3. **$E$ 矩阵（偏置/常数预测矩阵）**：描述了线性化引入的常数 $\mathbb{K}$ 在每一步的累积效应。

## 3. 紧凑形式与合并常数项 (式 3.22)
为了方便书写和后续求解，我们将矩阵形式简写，并将所有与优化变量 $\mathbf{\bar{u}}_k$ 无关的项合并为常数向量 $K$：

$$
\mathbf{\bar{e}}_k = P \mathbf{x}_D^k + H \mathbf{\bar{u}}_k + K \tag{3.22}
$$

其中，$K = E\mathbb{K} - \mathbf{\bar{r}}_k$ 包含了所有常数项。

> [!tip] 工程实现：
> 在代码中，$P$ 和 $H$ 只与系统模型 $A_d, B_d, C_d, D_d$ 和预测步数 $n_p$ 有关，可以**离线预先计算好**。
> 而在控制周期内（运行时），我们只需根据当前采样 $\mathbf{x}_D^k$ 和已知参考 $\mathbf{\bar{r}}_k$ 实时更新 $K$ 向量，然后直接组装成 QP 求解器需要的格式即可。

# 3.4 目标函数化简与输入增量化 (Cost Function & Input Increments)
> **💡 核心总结**：将上一节的预测方程代入代价函数后，我们需要化简掉常数项，并提取出优化变量。同时，为了解决“稳态误差”问题，MPC 通常不再直接优化绝对输入 $\mathbf{\bar{u}}$，而是优化**控制增量（变化量）** $\Delta \mathbf{\bar{u}}$，这极大提高了控制的平滑性和鲁棒性。

## 1. 目标函数的化简 (式 3.25 - 3.26)
MPC 的代价函数（仅以追踪误差为例，加上输入惩罚）展开后包含很多项。因为我们的目的是**优化控制输入 $\mathbf{\bar{u}}_k$**，所以所有**与 $\mathbf{\bar{u}}_k$ 无关的常数项**在求导或最优化时都会变成 0，可以直接丢弃，不影响最优解。

将上一节的 $\mathbf{\bar{e}}_k = P \mathbf{x}_D^k + H \mathbf{\bar{u}}_k + K$（式 3.22）代入二次代价函数 $J = \mathbf{\bar{e}}_k^T Q \mathbf{\bar{e}}_k + \mathbf{\bar{u}}_k^T R \mathbf{\bar{u}}_k$，展开并合并同类项后，得到标准的 QP 形式（式 3.25）：

$$
J = \frac{1}{2} \underbrace{\mathbf{\bar{u}}_k^T (H^T Q H + R)}_{G} \mathbf{\bar{u}}_k + \underbrace{(\mathbf{x}_D^{k^T} P^T + K^T)QH}_{W^T} \mathbf{\bar{u}}_k
$$

化简后即为（式 3.26）：

$$
J = \frac{1}{2} \mathbf{\bar{u}}_k^T G \mathbf{\bar{u}}_k + W^T \mathbf{\bar{u}}_k
$$

对比 QP 标准形式（3.19），可以直接提取出 Hessian 矩阵 $G$ 和梯度向量 $W^T$，喂给求解器。

## 2. 为什么要“输入增量化”？
原文提到一个核心问题：直接优化绝对输入 $\mathbf{\bar{u}}_k$ 会导致**稳态误差（steady state error）**。且一旦模型有轻微偏差，绝对输入会频繁剧烈波动。

**解决方案**：将代价函数中的优化变量从**绝对输入**改为**输入增量** $\Delta \mathbf{u}$。这也就是行业内常说的“增量式 MPC” (Delta-MPC)。它不仅能消除稳态误差，还能通过惩罚 $\Delta \mathbf{u}$ 让方向盘打得更平滑、乘坐更舒适。

## 3. 增量式的数学表达 (式 3.27 - 3.29)
**核心关系：当前输入 = 上一时刻输入 + 输入增量**。

用公式表达（式 3.27）：

$$
\mathbf{u}_D^{n+1} = \mathbf{u}_D^{k-1} + \sum_{i=1}^{n} \delta\mathbf{u}_i
$$

（即第 $n$ 步的绝对输入，等于上一时刻的基础输入 $\mathbf{u}_D^{k-1}$，加上未来 $n$ 步所有的增量 $\delta\mathbf{u}$ 的累积。）

**写成矩阵形式（式 3.28）：**
将所有未来输入序列 $\mathbf{\bar{u}}_k$ 拆解为：**已知的基础向量 $\mathbf{\bar{u}}_{k-1}$** + **下三角累积矩阵 $\Delta$ 乘以增量序列 $\delta\mathbf{\bar{u}}_k$**。

$$
\mathbf{\bar{u}}_k = \mathbf{\bar{u}}_{k-1} + \Delta \delta\mathbf{\bar{u}}_k
$$

* $\Delta$ 是一个对角元为 $I$ 的下三角矩阵，代表“累积”效应。
* $\delta\mathbf{\bar{u}}_k$ 是我们要优化的新变量（各步的增量）。

## 4. 重写预测误差方程 (式 3.29)
将式 (3.28) 代回上一节的预测误差方程（式 3.22），得到以**增量**为优化变量的新方程：

$$
\mathbf{\bar{e}}_k = P \mathbf{x}_D^k + H (\mathbf{\bar{u}}_{k-1} + \Delta \delta\mathbf{\bar{u}}_k) + K
$$

化简后得到式 (3.29)：

$$
\mathbf{\bar{e}}_k = P \mathbf{x}_D^k + H \Delta \delta\mathbf{\bar{u}}_k + K_{new}
$$

（其中 $K_{new}$ 吸收了 $H \mathbf{\bar{u}}_{k-1} + K$ 这一常数部分）。

接下来，将式 (3.29) 重新代入目标函数，提取出的 Hessian 矩阵和梯度向量就是关于 $\delta\mathbf{\bar{u}}_k$ 的了，直接交给 QP 求解器即可算出最优的**控制增量序列**。

![[Pasted image 20261129094128.png]]

---

> [!warning] 附录：公式渲染防踩坑
> 在这个笔记中，公式使用了 `$$...$$` 包裹，并且全部为简单的 LaTeX 语法（如 `\mathbf{}`，`\times`），去掉了所有可能引起 Obsidian 或其他插件报错的 `\begin{...}` 嵌套。直接复制即可完美渲染。
