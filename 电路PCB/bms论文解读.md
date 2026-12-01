[[fsac电气]]


![[Pasted image 20261115131834.png]]


工作过程如下：

1. BMS 检测到 `CELDA` 电压高于设定阈值  
    控制该节对应的光耦 `U1` 导通。
    
2. `U1` 输出侧的光敏三极管导通  
    它把 MOSFET `Q1` 的栅极拉向电芯负极。
    
3. `Q1` 是高边 P 沟道 MOSFET  
    栅极原本经 `R1`、`R2` 被拉到电芯正极附近，此时：
    
    $\[ V_{GS} \approx 0 \]$
    
    所以 Q1 关断。
    
    当 U1 把栅极拉低后：
    
    $\[ V_{GS} \approx -V_{\text{cell}} \]$
    
    P-MOS Q1 导通。
    
4. 电芯开始经 `Q1` 和 `R3` 放电
    
    $\[ \text{CELDA+} \rightarrow Q1 \rightarrow R3 \rightarrow \text{CELDA-} \]$
    
    其中 `R3` 就是核心的均衡/泄放电阻。它把这节高电压电芯的一部分充电电流旁路掉并发热。
    
5. 高电芯被“拖慢”，其他较低电芯继续充电  
    直到该节电芯电压回到允许范围，BMS 关闭 U1，Q1 关断，泄放停止。
    

元件作用可概括为：

|元件|作用|
|---|---|
|`Q1`|均衡开关；通常为 P 沟道 MOSFET|
|`R3`|均衡电阻，消耗高电芯多余能量|
|`U1`|光耦，用于控制侧与各串联电芯的浮地侧隔离|
|`R1`|将 Q1 栅极拉回源极，使默认状态为关断|
|`R2`|限制光耦输出、指示灯及栅极控制支路电流|
|`L1`|均衡状态指示灯；亮起通常表示该节正在泄放|

均衡电流近似为：

$\[ I_{\text{bal}} \approx \frac{V_{\text{cell}}}{R_3 + R_{DS(on)}} \]$

而 `R3` 的发热功率约为：

$\[ P_{R3} \approx \frac{V_{\text{cell}}^2}{R_3} \]$

例如单节锂电池约 \(4.2\,V\)，若希望约 \(100\,mA\) 均衡电流，则 `R3` 约为 \(42\,\Omega\)，实际发热约 \(0.42\,W\)，至少应选 \(1\,W\) 电阻，并留意多路同时均衡时的板上温升。

![[Pasted image 20261115132351.png]]


![[Pasted image 20261115133453.png]]



每颗 `TLP293-4` 内部有 4 个完全电气隔离的光耦通道，因此：

\[ 4\ \text{颗芯片} \times 4\ \text{通道/颗}=16\ \text{路均衡控制} \]

对应关系是：

|光耦通道|输入侧|输出侧|在均衡电路中的作用|
|---|---|---|---|
|通道 1|1 脚 Anode、2 脚 Cathode|16 脚 Collector、15 脚 Emitter|控制第 1 节电芯的均衡 MOSFET|
|通道 2|3、4|14、13|控制第 2 节|
|通道 3|5、6|12、11|控制第 3 节|
|通道 4|7、8|10、9|控制第 4 节|

这里有一个需要纠正的表述：

> “平衡需要 16 个电阻电路”

更准确应写成：

> 电池包有 16 节串联单体，因此需要 **16 路独立的均衡泄放支路**；每一路通常包含一个均衡电阻 `Rbal`、一个 MOSFET 和一个光耦输出通道。

每一路的动作逻辑是：

$\[ \text{MCU 控制光耦 LED} \rightarrow \text{光敏三极管导通} \rightarrow \text{MOSFET 导通} \rightarrow \text{该单体经过 }R_{bal}\text{ 泄放} \]$

之所以需要光耦，是因为 16 节电芯串联后，各节的负端参考电位都不同。例如：

- 第 1 节只在约 `0–4.2 V`；
- 第 8 节附近的共模电压可能约 `29 V`；
- 第 16 节附近可能到 `67.2 V`。

MCU 的 GPIO 不能直接把这些不同“地”的 MOSFET 栅极分别拉低，否则会短接不同单体的参考地。光耦用光传递控制信号，输入端和每节电芯侧没有电连接，因此每一路都可以浮在本节电芯自己的电位上。

也就是说，图中的 TLP293‑4 不负责“消耗电池能量”；真正发热、泄放能量的是每节旁边的均衡电阻。它负责的是把 MCU 的控制信号安全地送到每个不同电位的均衡开关上。

![[Pasted image 20261115222313.png]]`MAX7317` 是一个 **10 路 SPI GPIO 扩展器**。它负责让 MCU 用少量 SPI 引脚产生多路“均衡使能”信号，再去驱动前一页的 TLP293‑4 光耦输入端。

实际链路应当是：

$\[ \text{MCU SPI} \rightarrow \text{MAX7317 的 P0...P9} \rightarrow \text{光耦 LED} \rightarrow \text{光耦输出三极管} \rightarrow \text{P-MOS} \rightarrow R_{\text{bal}} \]$

它不接触 16 串电芯的高压采样节点，也不承载均衡功率。

## MAX7317 的作用与接法

它有 10 个 `P0–P9` 端口，每个端口可配置成输入或 **开漏输出**。这里应使用开漏输出，典型接法是：

$\[ 3.3V \rightarrow R_{\text{LED}} \rightarrow \text{TLP293 输入 LED} \rightarrow P_n \]$

- `Pn = Low`：MAX7317 吸电流，光耦 LED 亮，开启对应电芯的均衡；
- `Pn = High / Hi-Z`：光耦 LED 灭，P-MOS 默认关闭，停止均衡。

它的端口不是推挽输出，不能主动输出高电平给光耦供电；应当设计为“**低电平有效、由 MAX7317 灌电流**”。

MAX7317 供电为 2.25–3.6 V，因此接 3.3 V MCU 没问题；单端口电流能力实际应按几 mA 至十余 mA等级使用，足以驱动光耦 LED，但绝不能驱动均衡电阻、MOSFET 或任何功率负载。[Analog Devices](https://www.analog.com/en/products/max7317.html?utm_source=chatgpt.com)

## 16 节电芯需要几个 MAX7317？

TLP293‑4：

$\[ 4 \text{ 个光耦通道/颗} \times 4 \text{ 颗}=16 \text{ 路隔离控制} \]$

但 MAX7317 只有 10 路输出：

$\[ 10 \text{ 路/颗} < 16 \text{ 路均衡} \]$

因此，若每节电芯独立均衡，应至少需要：

$\[ \left\lceil\frac{16}{10}\right\rceil = 2 \text{ 颗 MAX7317} \]$

例如：

|器件|控制通道|
|---|---|
|MAX7317 #1|电芯 1–10 均衡使能|
|MAX7317 #2|电芯 11–16 均衡使能，余下 4 路备用|
|TLP293‑4 × 4|电芯 1–16 的隔离驱动|

两个 MAX7317 可以共用 `SCLK`、`DIN`，但必须各有独立 `CS`；也可以按芯片支持的串行级联方式连接。

![[Pasted image 20261116004410.png]]
这部分是他们对每个 16 串从板进行电压采样的核心：`AD7490` 是一颗 **16 路、12 位、SPI 输出的 SAR ADC**。它用内部模拟多路复用器，逐路选择 `VIN0–VIN15`，再由同一个 ADC 转换并通过 SPI 发给 MSP430。最高吞吐量可达 1 MSPS。[Analog Devices](https://www.analog.com/en/products/ad7490.html?utm_source=chatgpt.com)

它在这套 BMS 中的实际信号链应是：

$\[ \text{单体电芯两端电压} \rightarrow \text{前级差分/高共模电压转换} \rightarrow 0\sim5V\text{ 模拟信号} \rightarrow \text{AD7490 VIN}_0\sim\text{VIN}_{15} \rightarrow \text{SPI} \rightarrow \text{MSP430} \]$

重点是：`VIN0–VIN15` **不能直接连接 16 串电芯抽头**。

例如第 16 节上端相对从板地可能是约 \(67.2V\)，而 AD7490 输入最大只能到 \(5V\) 左右。论文前面的 `LT1990` 差分放大/电平转换电路，才是把每节的浮动电压转成 ADC 可接受的单端低压信号；AD7490 本身只负责数字化。

这页的供电设计含义是：

|引脚/网络|应采用的值|作用|
|---|--:|---|
|`VDD`|5 V|ADC 的模拟电源；要使用 0–5 V 输入范围时，必须在约 4.75–5.25 V|
|`REFIN`|2.5 V 精密基准|决定 ADC 满量程基准|
|`RANGE` 配置|`0`|输入范围变为 \(0\sim2\times REF_{IN}=0\sim5V\)|
|`VDRIVE`|3.3 V|SPI 数字逻辑电平，能直接接 MSP430/STM32 的 3.3 V IO|
|`AGND`|所有 AGND 引脚并在一起|ADC 模拟输入、参考与电源回流基准|

AD7490 的 `REFIN` 标称要求是 \(2.5V \pm 1\%\)。因此它虽然可以采 `0–5V`，但并不是使用 5 V 基准，而是 `REFIN = 2.5V`、软件设置 `RANGE=0` 后得到两倍参考电压量程。[analog.com](https://www.analog.com/media/en/technical-documentation/data-sheets/AD7490.pdf?utm_source=chatgpt.com)

对应的电压换算式为：

$\[ V_{\text{ADC}}=\frac{\text{Code}}{4096}\times 5.0V \]$

如果前级电路对单节电压有比例变换，则还要乘以前级的反算系数。

例如 ADC 读数为 `3440`：

$\[ V_{\text{ADC}}=\frac{3440}{4096}\times5 \approx4.20V \]$
