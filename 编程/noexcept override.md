## 各部分含义

### `override`

C++11 引入的**说明符（specifier）**，表示该函数重写（override）基类的虚函数。

- 编译器会检查基类中是否真的存在签名匹配的虚函数
    
- 如果签名不匹配（如漏了 `const`、参数类型不同），编译报错，而不是悄悄变成新函数
    
- 强烈建议在派生类重写虚函数时总是加上 `override`
    

### `noexcept`

C++11 引入的**异常说明（exception specification）**，表示该函数不会抛出异常（准确说是：若抛出异常，会调用 `std::terminate`）。

关键规则：

- 如果基类虚函数是 `noexcept`，派生类重写时**必须也是 `noexcept`**（不能放宽）
    
- 如果基类虚函数**不是** `noexcept`，派生类可以加 `noexcept`（可以收紧）