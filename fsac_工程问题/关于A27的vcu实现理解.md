# 无线烧录 


当前工程的“无线烧录”是一条分工明确的链路：

电脑/手机通过 Wi‑Fi 把固件交给 ESP32‑C5
        ↓
ESP32‑C5 通过 SPI3 与 STM32 通信
        ↓
STM32 重启，进入独立的 SPI Bootloader
        ↓
Bootloader 擦除、分块写入并校验 STM32 应用程序
        ↓
校验通过后启动新应用

**无线连接由 ESP32‑C5 提供；STM32 本身没有运行 Wi‑Fi 或网页服务器。** 本仓库包含 STM32 应用程序、Bootloader 和双方约定的 SPI 协议，但没有 ESP32‑C5 的固件实现，因此网页如何接收和暂存上传文件，无法仅凭这个仓库确认。[工程说明 (line 1)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/README.md:1)、[WebUI 说明 (line 1)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/WebUI/README.md:1)

## 1. 为什么需要单独的 Bootloader

STM32 Flash 被划成几个区域：[地址定义 (line 4)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Inc/boot_desc.h:4)

|地址|用途|
|---|---|
|`0x08000000`～`0x08006FFF`|Bootloader，28 KiB|
|`0x08007000`～`0x08007FFF`|升级进行中的标记|
|`0x08008000`～`0x0807EFFF`|VCU 主程序，最多 476 KiB|
|`0x0807F000`～`0x0807FFFF`|保留的配置/标定区域|

主程序的链接地址也是 `0x08008000`，所以交给升级程序的应当是**为该地址构建的主程序镜像**。升级时主程序已经停止运行，由位于另一块 Flash 区域的 Bootloader 改写主程序区域。[主程序链接脚本 (line 55)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/STM32G474XX_FLASH.ld:55)

## 2. 正在运行的 VCU 怎样进入升级模式

正常通信时，ESP32‑C5 是 **SPI 主机**，STM32 的 **SPI3 是从机**。ESP 可以发送 `ESP_SPI_COMMAND_ENTER_BOOTLOADER`。STM32 收到有效命令后调用 `BOOT_CONTROL_RequestUpdate(750U)`：把升级标志写入 `TAMP->BKP0R` 备份寄存器，并安排 **750 ms 后软件复位**，给 SPI 应答留时间。[命令处理 (line 231)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/esp_spi_transport.c:231)、[标志和复位 (line 31)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/boot_control.c:31)

还有一条备用入口：ESP 把请求线 **PD3** 持续拉高；应用程序检测到持续约 **300 ms** 后，也会写升级标志并安排复位。这用于正常 SPI 命令没有被正确解析的情况。[备用入口 (line 580)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/esp_spi_transport.c:580)

## 3. 复位后怎样决定运行谁

Bootloader 上电后检查三件事：应用向量表是否看起来有效、Flash 中是否有“升级未完成”标记、是否收到升级请求。[启动判断 (line 798)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:798)

- 有有效应用、没有未完成标记，也没有升级请求：直接跳到主程序。
- 有升级请求：等待 ESP 通过 SPI 发升级协议。
- Flash 标记显示升级未完成：留在 Bootloader，避免普通启动直接运行写到一半的应用。
- 若只是备份寄存器中残留了请求、ESP 在启动等待窗口内并未拉高 PD3，且旧应用仍有效：清除残留请求，返回旧应用。

跳转时，Bootloader 从 `0x08008000` 读取主程序的初始栈地址和复位入口，切换中断向量表，然后跳到主程序入口。[跳转代码 (line 164)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:164)

## 4. ESP 和 Bootloader 怎样交换数据

两者通过 SPI3 通信，另外用两根 GPIO 握手：**PD3** 是 ESP→STM32 的请求信号，**PD4** 是 STM32→ESP 的“已准备好”信号。每次 NSS 有效时传输一帧固定 **284 字节**的数据；一次发请求，另一次取响应。Bootloader 模式的 SPI 时钟按文档要求不超过 **1 MHz**。[接线与时序 (line 16)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/README.md:16)

一帧包含命令、序号、Flash 地址、数据长度、最多 **256 字节载荷**，以及载荷 CRC32 和整帧 CRC32。Bootloader 先校验帧格式与 CRC，错误时在响应中返回对应状态，不执行写入。[协议结构 (line 21)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Inc/spi_boot_protocol.h:21)、[请求校验 (line 551)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:551)

## 5. 真正的烧录顺序

1. **`INFO`**：ESP 查询 Bootloader 版本、最大应用大小、页大小和能力位。当前 Bootloader 版本为 **1.1.5**。[INFO 实现 (line 584)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:584)
2. **`BEGIN`**：ESP 告知镜像大小和预期整包 CRC32。Bootloader 先写入“升级未完成”标记，再擦除本次镜像覆盖的应用 Flash 页。[BEGIN 实现 (line 606)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:606)
3. **`WRITE`**：ESP 从 `0x08008000` 开始按地址顺序发送数据，每次最多 256 字节。Bootloader 要求地址连续，按 Flash 的 **8 字节双字**写入，并逐字节回读核对；最后不足 8 字节的部分用 `0xFF` 补齐。[WRITE 实现 (line 641)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:641)、[Flash 写入 (line 316)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:316)
4. **`END`**：检查写入字节数，重新计算 Flash 中整个镜像的 CRC32，并检查应用向量表。全部通过后才擦除“升级未完成”标记、清除升级请求。[END 实现 (line 688)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:688)
5. **`GO`**：Bootloader 先给 ESP 返回成功响应，再跳转运行新主程序。[GO 实现 (line 780)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:780)

如果 SPI 响应丢失，ESP 可以重发**相同序号且内容相同**的请求；Bootloader 会返回缓存的响应，避免把同一块 Flash 重写一遍。[重复请求处理 (line 729)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:729)
**能不能省掉 GPIO？可以，但要改通信协议：**

- **省掉 PD3**：ESP 定期通过 SPI 轮询；VCU 需要保持从机随时可接收，或设计“忙，请稍后重试”的响应。升级时 PD3 持续高电平这个备用入口也要另找实现。
- **省掉 PD4**：ESP 按约定延时后尝试传输，并在没有有效响应时重试；双方必须处理 VCU 尚未装好 DMA、Bootloader 正在擦 Flash 等情况。
- **两根都省**：可以设计成 ESP 固定周期轮询、VCU 预先准备空闲帧、命令应答延后一帧返回，但需要重做应用和 Bootloader 两套时序及超时恢复逻辑。


# 关于数模采集

模拟量：ADCIN1～ADCIN12

|板上通道|STM32 引脚|当前 VCU 内部用途|
|---|---|---|
|ADCIN1|PC0|按**第一路气瓶压力传感器**处理|
|ADCIN2|PC1|按**第二路气瓶压力传感器**处理|
|ADCIN3|PC2|按**第一路制动压力传感器**处理|
|ADCIN4|PC3|按**第二路制动压力传感器**处理|
|ADCIN5|PA0|检测 **TS OFF 灯相关的板端电压**及低电压掉线|
|ADCIN6|PA1|采集电压并上传；当前没有明确的 VCU 内部业务用途|
|ADCIN7|PA2|同上|
|ADCIN8|PA3|同上|
|ADCIN9|PA4|同上|
|ADCIN10|PA5|同上|
|ADCIN11|PA6|同上|
|ADCIN12|PA7|同上|

引脚对应关系见工程的 [CubeMX 配置 (line 273)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/stm32g474-lvcu.ioc:273)。前四路压力用途来自 [EBS_UpdateASInputs() (line 656)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/EBS.c:656)，ADCIN5 的用途来自 [EBS_UpdateTsDo8() (line 131)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/EBS.c:131)。




**采集过程**是：TIM3 以 **100 Hz** 触发 ADC1、ADC2 扫描；ADC1 扫 8 路、ADC2 扫 4 路，DMA 把 12 位原始值写到循环缓冲区。`adc_app.c` 再按板上 `ADCIN1～12` 的顺序整理，并换算成毫伏。代码每轮扫描取一次值，没有额外的多次采样平均滤波。[扫描与 DMA (line 3)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/adc_app.c:3)、[采集启动 (line 133)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/adc_app.c:133)

换算分两步
ADC 引脚电压 = 原始计数 / 4095 × 3.3 V
外部输入电压 = ADC 引脚电压 × (30 + 39) / 39


因此程序对外使用的 `ADCIN_GetMillivolts()` 是**还原板上分压之前的输入电压**。EBS 再把 ADCIN1～4 按 `0～5 V → 0～4000 kPa` 线性换算并在 5 V 处截断。例如输入约 2.5 V，就得到约 2000 kPa。

ADCIN5 则按配置阈值控制 TS OFF 灯相关输出：电压低于 **0.3 V** 持续 **3 秒**会锁存掉线状态。这里要与 **TS 高压是否建立**区分开：后者在当前代码中依据电机控制器通过 CAN 返回的母线电压判断，并非依据 ADCIN5。[ADCIN5 逻辑 (line 133)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/EBS.c:133)、[TS 高压判断 (line 667)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/EBS.c:667)

> [!note]  以第一路制动压力为例，代码路径是：

1. **ADCIN3（PC2）**采集压力传感器的模拟电压；第二路用 **ADCIN4（PC3）**。[通道使用 (line 656)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/EBS.c:656)
2. `adc_app.c` 把 12 位 ADC 读数换算为电压，并还原板上分压前的输入电压，存为毫伏。[电压换算 (line 87)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/adc_app.c:87)
3. `EBS_PressureFromAdc()` 假定传感器满足 **0～5 V 对应 0～4000 kPa**，按比例计算压力；超过 5 V 的读数按 5 V 处理。[压力换算 (line 214)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/EBS.c:214)


|输入|STM32 引脚|当前 VCU 内部用途|
|---|---|---|
|DIN1|PC9|**AIR+**：用于接触器/驱动许可、EBS 状态及测试联锁|
|DIN2|PC8|**AS+**：用于 AS 状态机、控制授权及故障判断|
|DIN3|PC7|读取并上传状态；未找到内部控制判断|
|DIN4|PC6|同上|
|DIN5|PD15|同上|
|DIN6|PD14|同上|
|DIN7|PD13|同上|
|DIN8|PD12|同上|
|DIN9|PD11|同上|
|DIN10|PD10|同上|
|DIN11|PD9|同上|

DIN 引脚表见 [工程 README (line 90)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/README.md:90)。`DIN_Read()` 会把**光耦造成的电平反相**：外部输入有效时，MCU 引脚是低电平，但上层代码得到 `IO_HIGH`。所以阅读 `DIN_Read(DIN1) == IO_HIGH` 时，应理解为“板上的 AIR+ 输入有效”，不能直接理解为 PC9 物理高电平。[DIN_Read 实现 (line 65)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/dio_app.c:65)

DIN1、DIN2 在 [EBS 状态机 (line 656)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/EBS.c:656)中转换为 `air_positive`、`as_positive`。另外 9 路目前由遥测代码逐路读取、打包成 `din_bits` 发出去；从现有业务代码无法确定它们在**实际线束上接的是哪些设备**。[遥测打包 (line 158)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/sensor_return.c:158)


# 关于数字控制

**输入是通过板上接线进入 ADC 或 DIN 引脚；输出也有专门实现，但当前工程的输出主要是数字开关量和通信指令，没有通用的模拟电压输出（DAC）控制。**

|类型|VCU 如何实现|例子|
|---|---|---|
|模拟输入|ADCIN1～12 → ADC 转换 → 软件换算|压力传感器电压换算为 kPa|
|数字输入|DIN1～11 → GPIO 读取|AIR+、AS+ 是否有效|
|数字输出|DOUT1～8 → GPIO 控制板上低端 MOS|阀、蜂鸣器、指示灯、安全回路|
|执行器控制|通过 CAN 发送数字报文|给 EHB 发目标制动行程，给电机控制器发转速/转矩指令|
|模拟输出|当前代码未配置通用 DAC 输出|没有看到“VCU 输出 0～5 V 来控制 EHB”的路径|


例如 EBS 使用压力传感器的**模拟输入**计算压力后，再由状态机决定阀是否动作；阀通过 **DO6、DO7 数字输出**控制，是开/关状态，并非输出一个随压力连续变化的电压



`DOUT_Write()` 是通用数字输出接口：传入 DOUT 编号和开关状态，它找到对应 GPIO，并控制外部低端 MOS。这里 `DOUT_LOW_SIDE` 会使 MCU 引脚输出高电平、MOS 导通，**板端输出被拉低**；因此分析实际阀动作时还要看外部电路的有效电平


# 关于当前main 函数的流程（26.12.25）


当前的 `main()` 是一个**没有 RTOS 的持续循环调度器**：启动时配置硬件和业务模块；运行时不断调用各模块的 `Process()`。100 Hz、50 Hz 等节拍由定时器或各模块自己的时间判断控制，**不是整个 `while(1)` 每秒只运行固定次数**。[main.c (line 159)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/main.c:159)
上电 → Bootloader 判断是否进入升级
     → VCU main() 初始化硬件和模块
     → 启动 CAN、遥控接收、TIM3
     → while(1)：接收数据 → 安全判断 → 计算控制 → 发送执行器命令 → 遥测与维护
     

## 一、进入 `main()` 之前

你之前看的 SPI Bootloader 位于 Flash 起始位置。它检查升级请求和应用是否有效；决定启动应用后，才跳到 `0x08008000`，执行 VCU 主程序的入口。以下讲的是**已经进入 VCU 应用后的 `main()`**。[Bootloader 启动判断 (line 798)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/bootloader/Src/bootloader.c:798)

二、`main()` 的启动阶段

`HAL_Init()` 初始化 HAL 基础设施和系统时基。随后检查是否曾请求进入 STM32 芯片内置的 **ROM USB DFU**；有请求就跳过去。正常情况下继续把启动阶段记录到调试日志，再用 `SystemClock_Config()` 将系统配置为 **170 MHz**。[入口和时钟 (line 166)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/main.c:166)

这里的 ROM DFU 检查与前面讨论的 **ESP→SPI Bootloader 无线升级**是两条不同入口。

### 2. 先建立安全的 GPIO 初态

`MX_GPIO_Init()` 除了配置引脚方向，还先设定 DO 输出初态。例如代码让 EBS 阀相关输出保持截止、先断开 SDC 安全回路，并将 ESP 握手线置为未就绪。之后恢复 TS OFF 灯掉线锁存状态、初始化 ASSI 灯带，并启动 TIM6 心跳定时器。[GPIO 初态 (line 946)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/main.c:946)、[启动顺序 (line 189)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/main.c:189)

### 3. 初始化通信、采样和定时器外设

接着依次初始化 DMA、USART3 遥控接收、USB 调试口、ADC1/ADC2、三路 FDCAN、与 ESP 通信的 SPI3、独立看门狗 IWDG，以及 TIM3。此时大部分操作是在**配置外设**，还没有进入主循环处理车辆控制。[外设初始化 (line 204)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/main.c:204)


随后：

- `ESP_SPI_Init()` 初始化 SPI 应用协议的状态和缓冲区；
- `ECTL_Init()` 从 Flash 加载电机、转向、制动等配置；没有有效记录则使用默认值；
- `CAN_Start()` 启动三路 CAN。**CAN 启动失败只记录错误并继续**，以保留 SPI 诊断链路；
- `UART_StartCRSF()` 启动遥控数据的 DMA 接收；
- `HAL_TIM_Base_Start_IT(&htim3)` 启动 **100 Hz TIM3**，从此开始产生 ADC 采样触发和控制节拍。[业务模块启动 (line 228)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/main.c:228)

## 三、主循环每轮做什么

主循环从 [第 263 行 (line 263)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/main.c:263)开始，可以按数据流理解：

|顺序|调用|作用|
|--:|---|---|
|1|`USB_DEBUG_Process()`、`USB_CONSOLE_Process()`|非阻塞地发送调试日志，处理 USB 控制台命令|
|2|`UART_Process()`|解析 USART3 DMA 收到的 ELRS/CRSF 遥控数据|
|3|`CAN_Process()`|从三路 CAN 接收队列取报文，分发 EHB、SBW、电机、IPC 等反馈，并处理 CAN 错误恢复|
|4|`EBS_Process()`|读取 AIR+、AS+、压力等状态，运行 AS/EBS 安全状态机及相关输出|
|5|`IPC_Control_Process()`|在 IPC 获得控制权时计算驱动、制动、转向相关输出|
|6|`EBS_DoutTestProcess()`|每轮检查手动 DO 测试的联锁与超时|
|7|`ECTL_Process()`、`EHB_Process()`、`SBW_Process()`|按控制权和发送节拍，分别处理电机、液压制动和转向指令|
|8|`AMI_CAN_Process()`、`IPC_CAN_Process()`|向显示/其他控制单元广播状态和 IPC 反馈|
|9|`ASSI_Process()`|刷新灯带；SPI 忙时可延后|
|10|`ESP_SPI_Process()`|与 ESP32‑C5 交换遥测、配置和升级命令|
|11|`SENSOR_RETURN_Process()`|整理 ADC、DIN、CAN 和控制状态，生成遥测快照|
|12|看门狗、`ADCIN_Process()`、`BOOT_CONTROL_Process()`|喂狗；启动/维护 ADC DMA 并更新毫伏值；到期时执行升级请求的延迟复位|

这个**调用顺序有实际意义**：先解析最新遥控和 CAN 反馈，再让 EBS 判断安全状态，然后 IPC 计算输出，最后 ECTL/EHB/SBW 才尝试给执行器发指令。例如电机控制不会先使用一份尚未经过本轮 EBS、IPC 检查的数据。[主循环代码 (line 263)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/main.c:263)

# 关于灯带的控制逻辑代码
这里的“灯带”主要指 **HD1（PC5）和 HD2（PC4）驱动的 WS2815 灯带**，控制代码在 [assi.c (line 1)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/assi.c:1)。它与板上的绿色心跳 LED、红色故障 LED、DO1 的 TS OFF 灯是不同输出。

## 1. 谁决定灯带颜色

**EBS 状态机决定显示模式，ASSI 模块负责把模式变成灯带波形。** 当车辆进入某个 AS 状态时，`EBS_EnterASState()` 调用 `ASSI_SetMode()`

|AS 状态|灯带显示|
|---|---|
|OFF、等待 TS、各项自检、等待 IPC|熄灭|
|READY|黄灯常亮|
|DRIVING|黄灯以 3 Hz 闪烁|
|FINISHED|蓝灯常亮|
|EMERGENCY|蓝灯以 3 Hz 闪烁|


例如从 READY 进入 DRIVING 时，EBS 执行 `ASSI_SetMode(ASSI_MODE_YELLOW_BLINK_3HZ)`。它只是**改变目标模式并记录切换时间**，不会在这一行立刻发送灯带数据。[模式设置 (line 286)](/home/amoy/Projects/embedded/mcu_controller/stm32g474-lvcu/Core/Src/assi.c:286)




2. 闪烁和亮度怎样计算
主循环不断调用 `ASSI_Process()`。它根据当前模式和 `HAL_GetTick()` 计算此刻该亮还是该灭；3 Hz 大约是**亮 167 ms、灭 167 ms**。黄色对应红、绿两个颜色分量同时输出，蓝色只输出蓝分量。
