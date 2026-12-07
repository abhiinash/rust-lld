# Chapter 14

# Bridge: Separating Abstraction from Implementation

## Learning objectives

- separate an interface hierarchy from implementation variation;
- avoid Cartesian-product class trees;
- implement bridges with traits, generics, and composition;
- recognize platform abstraction and runtime dispatch;
- choose ownership and lifetime boundaries for the implementation.

## Remote controls and devices

A device management library supports remote controls and devices. If controls and device types are modeled in one inheritance hierarchy, we produce combinations: basic-TV, advanced-TV, basic-radio, advanced-radio. The number grows as both axes change.

```rust
trait Device {
    fn power(&mut self);
    fn volume(&mut self, by: i32);
}

struct Tv { on: bool, volume: u32 }
impl Device for Tv {
    fn power(&mut self) { self.on = !self.on; }
    fn volume(&mut self, by: i32) { self.volume = self.volume.saturating_add_signed(by as isize); }
}

trait Remote {
    fn toggle_power(&mut self);
}

struct BasicRemote<'a, D: Device> { device: &'a mut D }
impl<'a, D: Device> Remote for BasicRemote<'a, D> {
    fn toggle_power(&mut self) { self.device.power(); }
}

fn main() {
    let mut tv = Tv { on: false, volume: 20 };
    let mut remote = BasicRemote { device: &mut tv };
    remote.toggle_power();
}
```
