import * as CANNON from 'cannon-es';

/**
 * Lightweight cannon-es character physics world used in interactive Game-Test (WASD) mode.
 * Handles gravity, floor collision, jump impulse, and bounded arena containment.
 */
export class CharacterPhysicsWorld {
  public readonly world: CANNON.World;
  public readonly playerBody: CANNON.Body;
  private readonly groundBody: CANNON.Body;
  private readonly halfHeight = 0.89;
  private readonly arenaRadius = 4.6;
  public isGrounded = true;

  constructor() {
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -18.5, 0),
    });

    const groundMat = new CANNON.Material('ground');
    const playerMat = new CANNON.Material('player');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(groundMat, playerMat, {
        friction: 0.0,
        restitution: 0.0,
      }),
    );

    this.groundBody = new CANNON.Body({
      mass: 0,
      material: groundMat,
      shape: new CANNON.Plane(),
    });
    this.groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(this.groundBody);

    this.playerBody = new CANNON.Body({
      mass: 72,
      material: playerMat,
      fixedRotation: true,
      linearDamping: 0.05,
      position: new CANNON.Vec3(0, this.halfHeight, 0),
      shape: new CANNON.Cylinder(0.28, 0.28, this.halfHeight * 2, 12),
    });
    this.world.addBody(this.playerBody);
  }

  public jump(impulseSpeed = 7.4): void {
    if (!this.isGrounded) return;
    this.playerBody.velocity.y = impulseSpeed;
    this.isGrounded = false;
  }

  public step(dt: number, targetVx: number, targetVz: number): { x: number; y: number; z: number; vy: number; grounded: boolean } {
    const safeDt = Math.min(dt, 0.05);

    // Smooth horizontal velocity tracking
    const blend = 1 - Math.exp(-14 * safeDt);
    this.playerBody.velocity.x += (targetVx - this.playerBody.velocity.x) * blend;
    this.playerBody.velocity.z += (targetVz - this.playerBody.velocity.z) * blend;

    this.world.step(1 / 60, safeDt, 3);

    // Clamp softly to studio circular platform
    const rSq = this.playerBody.position.x * this.playerBody.position.x + this.playerBody.position.z * this.playerBody.position.z;
    if (rSq > this.arenaRadius * this.arenaRadius) {
      const r = Math.sqrt(rSq);
      const s = this.arenaRadius / r;
      this.playerBody.position.x *= s;
      this.playerBody.position.z *= s;
    }

    // Clamp floor contact cleanly
    if (this.playerBody.position.y <= this.halfHeight + 0.005) {
      this.playerBody.position.y = this.halfHeight;
      if (this.playerBody.velocity.y < 0) {
        this.playerBody.velocity.y = 0;
      }
      this.isGrounded = true;
    } else {
      this.isGrounded = false;
    }

    return {
      x: this.playerBody.position.x,
      y: this.playerBody.position.y - this.halfHeight,
      z: this.playerBody.position.z,
      vy: this.playerBody.velocity.y,
      grounded: this.isGrounded,
    };
  }

  public reset(): void {
    this.playerBody.position.set(0, this.halfHeight, 0);
    this.playerBody.velocity.set(0, 0, 0);
    this.isGrounded = true;
  }
}
