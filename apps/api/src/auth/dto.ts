import { IsEmail, IsString, MinLength, MaxLength } from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: '邮箱格式不正确' })
  email!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password!: string;
}

export class RefreshDto {
  @IsString()
  refreshToken!: string;
}

export class EmbedDto {
  /** 门户后端持有的共享密钥（EMBED_JWT_SECRET） */
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  secret!: string;
}
